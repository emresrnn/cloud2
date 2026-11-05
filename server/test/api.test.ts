import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../src/app.js';
import { openDb } from '../src/db/db.js';
import { MockProvider } from '../src/providers/mock/MockProvider.js';
import type { ProviderRegistry } from '../src/providers/registry.js';

let ctx: Awaited<ReturnType<typeof buildApp>>;
let base: string;

beforeAll(async () => {
  const providers: ProviderRegistry = new Map([
    ['lol', new MockProvider('lol', { seed: 1 })],
    ['cs2', new MockProvider('cs2', { seed: 2 })],
    ['valorant', new MockProvider('valorant', { seed: 3 })],
  ]);
  ctx = await buildApp({ db: openDb(':memory:'), providers, serveStatic: false });
  await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
});
afterAll(() => ctx.app.close());

async function register(username: string) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, email: `${username}@example.com`, password: 'longpassword' },
  });
  return res;
}

describe('HTTP API', () => {
  it('lists and fetches matches', async () => {
    const list = await ctx.app.inject('/api/matches?game=cs2');
    const { matches } = list.json();
    expect(matches.length).toBeGreaterThan(5);
    const live = matches.find((m: { status: string }) => m.status === 'live');
    const detail = await ctx.app.inject(`/api/matches/cs2/${live.id}`);
    expect(detail.json().live.kind).toBe('shooter');
    expect((await ctx.app.inject('/api/matches/cs2/nope')).statusCode).toBe(404);
    expect((await ctx.app.inject('/api/matches/chess/1')).statusCode).toBe(404);
  });

  it('registers, logs in and out', async () => {
    const res = await register('tester');
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === 'sid')!;
    expect(cookie.httpOnly).toBe(true);
    const me = await ctx.app.inject({ url: '/api/auth/me', cookies: { sid: cookie.value } });
    expect(me.json().user.username).toBe('tester');

    expect((await register('tester')).statusCode).toBe(409);
    const bad = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { login: 'tester', password: 'wrongpassword' } });
    expect(bad.statusCode).toBe(401);
    const good = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { login: 'tester@example.com', password: 'longpassword' } });
    expect(good.statusCode).toBe(200);

    await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: { sid: cookie.value } });
    const after = await ctx.app.inject({ url: '/api/auth/me', cookies: { sid: cookie.value } });
    expect(after.json().user).toBeNull();
  });

  it('validates registration input', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'a', email: 'x', password: '1' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('sockets', () => {
  it('streams match state and relays chat between users', async () => {
    const sid = (await register('chatter')).cookies.find((c) => c.name === 'sid')!.value;
    const { matches } = (await ctx.app.inject('/api/matches?game=lol')).json();
    const live = matches.find((m: { status: string }) => m.status === 'live');
    const room = { game: 'lol', id: live.id };

    const opts = { transports: ['websocket'], forceNew: true };
    const guest: Socket = connect(base, opts);
    const user: Socket = connect(base, { ...opts, extraHeaders: { cookie: `sid=${sid}` } });

    const joined = await guest.timeout(3000).emitWithAck('match:join', room);
    expect(joined.match.live.kind).toBe('lol');
    await user.timeout(3000).emitWithAck('match:join', room);

    const denied = await guest.timeout(3000).emitWithAck('chat:send', { ...room, body: 'hi' });
    expect(denied.error).toMatch(/Log in/);

    const received = new Promise((resolve) => guest.once('chat:message', resolve));
    const sent = await user.timeout(3000).emitWithAck('chat:send', { ...room, body: 'hello room' });
    expect(sent.message.body).toBe('hello room');
    expect(await received).toMatchObject({ body: 'hello room', username: 'chatter' });

    const history = (await ctx.app.inject(`/api/chat/lol/${live.id}`)).json();
    expect(history.messages.at(-1).body).toBe('hello room');

    guest.close();
    user.close();
  });
});
