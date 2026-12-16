import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server as IOServer } from 'socket.io';
import { isGameId, roomKey, type ChatMessage, type GameId, type PublicUser } from '@esp/shared';
import { AuthError, AuthService, SESSION_COOKIE, SESSION_MAX_AGE_S, loginSchema, readCookie, registerSchema } from './auth/auth.js';
import { ChatError, ChatService } from './chat/chat.js';
import type { DB } from './db/db.js';
import { LiveHub } from './live/LiveHub.js';
import type { ProviderRegistry } from './providers/registry.js';

export interface AppDeps {
  db: DB;
  providers: ProviderRegistry;
  secureCookies?: boolean;
  serveStatic?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: PublicUser | null;
  }
}

export async function buildApp({ db, providers, secureCookies = false, serveStatic = true }: AppDeps) {
  const app = Fastify({ logger: process.env.NODE_ENV === 'test' ? false : { level: 'warn' } });
  const auth = new AuthService(db);
  const chat = new ChatService(db);

  await app.register(cookie);
  app.decorateRequest('user', null);
  app.addHook('preHandler', async (req) => {
    req.user = auth.userForToken(req.cookies[SESSION_COOKIE]);
  });

  const setSession = (reply: FastifyReply, token: string) =>
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookies,
      path: '/',
      maxAge: SESSION_MAX_AGE_S,
    });

  const providerFor = (req: FastifyRequest, reply: FastifyReply) => {
    const { game } = req.params as { game: string };
    const p = isGameId(game) ? providers.get(game) : undefined;
    if (!p) reply.code(404).send({ error: 'Unknown game' });
    return p;
  };

  const upstream = (reply: FastifyReply, err: unknown) => {
    app.log.warn({ err }, 'provider error');
    return reply.code(502).send({ error: 'The data source is not responding. Try again shortly.' });
  };

  // ---------- data ----------

  app.get('/api/games', async () =>
    [...providers.entries()].map(([id, p]) => ({ id, source: p.source })),
  );

  app.get('/api/matches', async (req, reply) => {
    const { game } = req.query as { game?: string };
    const wanted = [...providers.entries()].filter(([id]) => !game || id === game);
    const results = await Promise.allSettled(wanted.map(([, p]) => p.listMatches()));
    const matches = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const failed = wanted.filter((_, i) => results[i].status === 'rejected').map(([id]) => id);
    if (failed.length === wanted.length && wanted.length) return upstream(reply, (results[0] as PromiseRejectedResult).reason);
    return { matches, failed };
  });

  app.get('/api/matches/:game/:id', async (req, reply) => {
    const p = providerFor(req, reply);
    if (!p) return;
    try {
      const m = await p.getMatch((req.params as { id: string }).id);
      return m ?? reply.code(404).send({ error: 'Match not found' });
    } catch (err) {
      return upstream(reply, err);
    }
  });

  app.get('/api/players/:game/:id', async (req, reply) => {
    const p = providerFor(req, reply);
    if (!p) return;
    try {
      const player = await p.getPlayer((req.params as { id: string }).id);
      return player ?? reply.code(404).send({ error: 'Player not found' });
    } catch (err) {
      return upstream(reply, err);
    }
  });

  app.get('/api/teams/:game/:id', async (req, reply) => {
    const p = providerFor(req, reply);
    if (!p) return;
    try {
      const team = await p.getTeam((req.params as { id: string }).id);
      return team ?? reply.code(404).send({ error: 'Team not found' });
    } catch (err) {
      return upstream(reply, err);
    }
  });

  // ---------- auth ----------

  app.post('/api/auth/register', async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    try {
      const { user, token } = await auth.register(parsed.data);
      setSession(reply, token);
      return { user };
    } catch (err) {
      if (err instanceof AuthError) return reply.code(err.status).send({ error: err.message });
      throw err;
    }
  });

  app.post('/api/auth/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Enter your username and password' });
    try {
      const { user, token } = await auth.login(parsed.data);
      setSession(reply, token);
      return { user };
    } catch (err) {
      if (err instanceof AuthError) return reply.code(err.status).send({ error: err.message });
      throw err;
    }
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) auth.logout(token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => ({ user: req.user }));

  // ---------- chat (history over HTTP, live over socket) ----------

  app.get('/api/chat/:game/:id', async (req, reply) => {
    const { game, id } = req.params as { game: string; id: string };
    if (!isGameId(game)) return reply.code(404).send({ error: 'Unknown game' });
    const { before } = req.query as { before?: string };
    return { messages: chat.history(roomKey(game, id), before ? Number(before) : undefined) };
  });

  // ---------- static web build ----------

  const webDist = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (serveStatic && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  } else if (serveStatic) {
    // No build yet: explain instead of a bare 404.
    const webPort = process.env.WEB_PORT ?? '5173';
    app.get('/', (_req, reply) =>
      reply
        .type('text/html')
        .send(
          `<!doctype html><meta charset="utf-8"><title>Scoreline</title><body style="font:15px system-ui;padding:40px;max-width:560px">` +
            `<h1 style="font-size:20px">The web app is not built</h1>` +
            `<p>In dev mode (<code>npm run dev</code>) open <a href="http://localhost:${webPort}">http://localhost:${webPort}</a>.</p>` +
            `<p>To serve it from this port, run <code>start.bat</code> or <code>npm run build</code> first.</p>`,
        ),
    );
  }

  // ---------- sockets ----------

  const io = new IOServer(app.server, { serveClient: false, cors: { origin: false } });
  const hub = new LiveHub(providers, (room, event, payload) => io.to(`match:${room}`).emit(event, payload));

  io.on('connection', (socket) => {
    const token = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
    const currentUser = () => auth.userForToken(token);
    const parse = (data: unknown): { game: GameId; id: string } | null => {
      const d = data as { game?: string; id?: string } | null;
      if (!d || typeof d.id !== 'string' || !d.game || !isGameId(d.game) || d.id.length > 64) return null;
      return { game: d.game, id: d.id };
    };

    socket.on('match:join', async (data, ack?: (res: unknown) => void) => {
      const m = parse(data);
      if (!m) return ack?.({ error: 'Bad request' });
      const key = roomKey(m.game, m.id);
      await socket.join([`match:${key}`, `chat:${key}`]);
      const detail = await hub.join(socket.id, m.game, m.id).catch(() => null);
      ack?.({ match: detail });
    });

    socket.on('match:leave', (data) => {
      const m = parse(data);
      if (!m) return;
      const key = roomKey(m.game, m.id);
      socket.leave(`match:${key}`);
      socket.leave(`chat:${key}`);
      hub.leave(socket.id, m.game, m.id);
    });

    socket.on('chat:send', (data, ack?: (res: { error?: string; message?: ChatMessage }) => void) => {
      const user = currentUser();
      if (!user) return ack?.({ error: 'Log in to chat' });
      const m = parse(data);
      if (!m) return ack?.({ error: 'Bad request' });
      try {
        const msg = chat.send(user, roomKey(m.game, m.id), (data as { body?: unknown }).body);
        io.to(`chat:${msg.room}`).emit('chat:message', msg);
        ack?.({ message: msg });
      } catch (err) {
        if (err instanceof ChatError) return ack?.({ error: err.message });
        throw err;
      }
    });

    socket.on('chat:delete', (data, ack?: (res: { error?: string }) => void) => {
      const user = currentUser();
      const id = Number((data as { messageId?: unknown })?.messageId);
      if (!user || !Number.isInteger(id)) return ack?.({ error: 'Not allowed' });
      try {
        const room = chat.delete(user, id);
        if (room) io.to(`chat:${room}`).emit('chat:deleted', { id });
        ack?.({});
      } catch (err) {
        ack?.({ error: err instanceof Error ? err.message : 'Failed' });
      }
    });

    socket.on('chat:report', (data, ack?: (res: { error?: string }) => void) => {
      const user = currentUser();
      const id = Number((data as { messageId?: unknown })?.messageId);
      if (!user || !Number.isInteger(id)) return ack?.({ error: 'Log in to report' });
      chat.report(user, id);
      ack?.({});
    });

    socket.on('disconnect', () => hub.leaveAll(socket.id));
  });

  app.addHook('onClose', async () => {
    hub.stopAll();
    io.close();
  });

  return { app, io, hub };
}
