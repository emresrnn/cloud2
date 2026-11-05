import { describe, expect, it } from 'vitest';
import { ChatService } from '../src/chat/chat.js';
import { openDb } from '../src/db/db.js';

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, username, email, password_hash) VALUES (1, 'ana', 'a@x.io', 'h'), (2, 'bo', 'b@x.io', 'h')").run();
  let t = 1_000_000;
  const chat = new ChatService(db, () => t);
  return { chat, tick: (ms: number) => (t += ms) };
}
const ana = { id: 1, username: 'ana', role: 'user' as const };
const bo = { id: 2, username: 'bo', role: 'user' as const };
const mod = { id: 2, username: 'bo', role: 'mod' as const };

describe('ChatService', () => {
  it('stores, cleans and returns messages in order', () => {
    const { chat, tick } = setup();
    chat.send(ana, 'lol/1', '  hello\n\tworld ');
    tick(2000);
    chat.send(bo, 'lol/1', 'gg');
    tick(2000);
    chat.send(bo, 'lol/2', 'other room');
    const h = chat.history('lol/1');
    expect(h.map((m) => m.body)).toEqual(['hello world', 'gg']);
    expect(h[1].username).toBe('bo');
  });

  it('rejects empty and too long messages', () => {
    const { chat } = setup();
    expect(() => chat.send(ana, 'r', '   ')).toThrow(/empty/);
    expect(() => chat.send(ana, 'r', 'x'.repeat(301))).toThrow(/longer/);
    expect(() => chat.send(ana, 'r', 42)).toThrow();
  });

  it('rate limits', () => {
    const { chat, tick } = setup();
    chat.send(ana, 'r', 'one');
    expect(() => chat.send(ana, 'r', 'two')).toThrow(/Slow down/);
    for (let i = 0; i < 9; i++) {
      tick(1100);
      chat.send(ana, 'r', `m${i}`);
    }
    tick(1100);
    expect(() => chat.send(ana, 'r', 'eleventh')).toThrow(/Too many/);
    tick(30_000);
    expect(() => chat.send(ana, 'r', 'later')).not.toThrow();
  });

  it('only owners and mods can delete', () => {
    const { chat } = setup();
    const m = chat.send(ana, 'r', 'hi');
    expect(() => chat.delete(bo, m.id)).toThrow(/Not allowed/);
    expect(chat.delete(mod, m.id)).toBe('r');
    expect(chat.history('r')).toHaveLength(0);
  });
});
