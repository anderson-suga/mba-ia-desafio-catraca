import { randomBytes } from 'node:crypto';
import { pool } from '../../db/pool.js';
import { config } from '../../config.js';
import { sha256Hex } from '../../lib/password.js';
import { newSessionId } from '../../lib/ids.js';

export const SESSION_COOKIE = 'catraca_session';

export type UserRole = 'organizer' | 'participant';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

/** Opaque session token: 32 CSPRNG bytes, base64url. Only its SHA-256 is stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export async function createSession(userId: string): Promise<string> {
  const token = newSessionToken();
  await pool.query(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [newSessionId(), userId, sha256Hex(token), config.SESSION_TTL_HOURS],
  );
  return token;
}

export async function findUserBySessionToken(token: string): Promise<SessionUser | null> {
  const { rows } = await pool.query<SessionUser>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.expires_at > now()`,
    [sha256Hex(token)],
  );
  return rows[0] ?? null;
}

export async function revokeSession(token: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256Hex(token)]);
}

export function sessionCookieOptions(maxAgeSeconds?: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: config.COOKIE_SECURE,
    ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds } : {}),
  };
}
