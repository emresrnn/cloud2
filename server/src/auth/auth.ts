import { hash, verify } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { PublicUser } from '@esp/shared';
import type { DB } from '../db/db.js';

export const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 30;

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(20, 'Username must be at most 20 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers and _ only'),
  email: z.string().trim().email('Enter a valid email').max(200),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

export const loginSchema = z.object({
  login: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(200),
});

interface UserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  role: 'user' | 'mod';
  banned: number;
}

export class AuthError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export class AuthService {
  private readonly mods: Set<string>;

  constructor(private readonly db: DB, modUsernames = process.env.MOD_USERNAMES ?? '') {
    this.mods = new Set(modUsernames.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  }

  async register(input: z.infer<typeof registerSchema>): Promise<{ user: PublicUser; token: string }> {
    const exists = this.db
      .prepare('SELECT username, email FROM users WHERE username = ? OR email = ?')
      .get(input.username, input.email) as { username: string; email: string } | undefined;
    if (exists) {
      throw new AuthError(409, exists.username.toLowerCase() === input.username.toLowerCase() ? 'Username is taken' : 'Email is already registered');
    }
    const passwordHash = await hash(input.password);
    const role = this.mods.has(input.username.toLowerCase()) ? 'mod' : 'user';
    const res = this.db
      .prepare('INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(input.username, input.email, passwordHash, role);
    const user: PublicUser = { id: Number(res.lastInsertRowid), username: input.username, role };
    return { user, token: this.createSession(user.id) };
  }

  async login(input: z.infer<typeof loginSchema>): Promise<{ user: PublicUser; token: string }> {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
      .get(input.login, input.login) as UserRow | undefined;
    // Always run a verify so timing does not reveal which usernames exist.
    const ok = row ? await verify(row.password_hash, input.password) : await verify(await dummyHash(), input.password).then(() => false);
    if (!row || !ok) throw new AuthError(401, 'Wrong username or password');
    if (row.banned) throw new AuthError(403, 'This account is banned');
    return { user: toPublic(row), token: this.createSession(row.id) };
  }

  logout(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  userForToken(token: string | undefined): PublicUser | null {
    if (!token) return null;
    const row = this.db
      .prepare(
        'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ? AND u.banned = 0',
      )
      .get(token, Date.now()) as UserRow | undefined;
    return row ? toPublic(row) : null;
  }

  ban(userId: number) {
    this.db.prepare('UPDATE users SET banned = 1 WHERE id = ?').run(userId);
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  private createSession(userId: number): string {
    const token = randomBytes(32).toString('base64url');
    this.db
      .prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
      .run(token, userId, Date.now() + SESSION_DAYS * 86400_000);
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    return token;
  }
}

export const SESSION_MAX_AGE_S = SESSION_DAYS * 86400;

// Hash of a random string, used to equalize login timing for unknown users.
let dummy: Promise<string> | undefined;
const dummyHash = () => (dummy ??= hash(randomBytes(16).toString('hex')));

function toPublic(row: UserRow): PublicUser {
  return { id: row.id, username: row.username, role: row.role === 'mod' ? 'mod' : 'user' };
}

/** Reads one cookie from a raw Cookie header (used for the socket handshake). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}
