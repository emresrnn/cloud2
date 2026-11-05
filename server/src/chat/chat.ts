import { CHAT_MAX_LENGTH, type ChatMessage, type PublicUser } from '@esp/shared';
import type { DB } from '../db/db.js';

export class ChatError extends Error {}

interface Row {
  id: number;
  room: string;
  user_id: number;
  username: string;
  body: string;
  created_at: string;
}

const toMessage = (r: Row): ChatMessage => ({
  id: r.id,
  room: r.room,
  userId: r.user_id,
  username: r.username,
  body: r.body,
  createdAt: r.created_at,
});

/**
 * Chat storage and rules: one room per match, messages persisted in SQLite.
 * Rate limit: one message per `minIntervalMs` and at most `burst` per 30 seconds.
 */
export class ChatService {
  private lastSent = new Map<number, number[]>();

  constructor(
    private readonly db: DB,
    private readonly now: () => number = Date.now,
    private readonly minIntervalMs = 1000,
    private readonly burst = 10,
  ) {}

  history(room: string, beforeId?: number, limit = 50): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT m.id, m.room, m.user_id, u.username, m.body, m.created_at
         FROM messages m JOIN users u ON u.id = m.user_id
         WHERE m.room = ? AND m.deleted = 0 AND m.id < ?
         ORDER BY m.id DESC LIMIT ?`,
      )
      .all(room, beforeId ?? Number.MAX_SAFE_INTEGER, Math.min(limit, 100)) as Row[];
    return rows.reverse().map(toMessage);
  }

  send(user: PublicUser, room: string, rawBody: unknown): ChatMessage {
    if (typeof rawBody !== 'string') throw new ChatError('Invalid message');
    // Collapse whitespace and strip control characters.
    const body = rawBody.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!body) throw new ChatError('Message is empty');
    if (body.length > CHAT_MAX_LENGTH) throw new ChatError(`Message is longer than ${CHAT_MAX_LENGTH} characters`);

    const now = this.now();
    const recent = (this.lastSent.get(user.id) ?? []).filter((t) => now - t < 30_000);
    if (recent.length && now - recent[recent.length - 1] < this.minIntervalMs) throw new ChatError('Slow down a little');
    if (recent.length >= this.burst) throw new ChatError('Too many messages, wait a few seconds');
    recent.push(now);
    this.lastSent.set(user.id, recent);

    const res = this.db.prepare('INSERT INTO messages (room, user_id, body) VALUES (?, ?, ?)').run(room, user.id, body);
    const row = this.db
      .prepare(
        'SELECT m.id, m.room, m.user_id, u.username, m.body, m.created_at FROM messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?',
      )
      .get(res.lastInsertRowid) as Row;
    return toMessage(row);
  }

  /** Deletes a message. Mods can delete any, users only their own. Returns its room. */
  delete(user: PublicUser, messageId: number): string | null {
    const row = this.db.prepare('SELECT room, user_id FROM messages WHERE id = ? AND deleted = 0').get(messageId) as
      | { room: string; user_id: number }
      | undefined;
    if (!row) return null;
    if (user.role !== 'mod' && row.user_id !== user.id) throw new ChatError('Not allowed');
    this.db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(messageId);
    return row.room;
  }

  report(user: PublicUser, messageId: number) {
    this.db.prepare('INSERT OR IGNORE INTO reports (message_id, reporter_id) VALUES (?, ?)').run(messageId, user.id);
  }
}
