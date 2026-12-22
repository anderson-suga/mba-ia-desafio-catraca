import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { config } from '../../config.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { newUserId } from '../../lib/ids.js';
import { conflict, invalidRequest, unauthorized } from '../../lib/errors.js';
import {
  SESSION_COOKIE,
  createSession,
  findUserBySessionToken,
  revokeSession,
  sessionCookieOptions,
  type SessionUser,
} from './session.js';

const registerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(200),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
});

function setNoStore(reply: FastifyReply): void {
  reply.header('Cache-Control', 'no-store');
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, {
    ...sessionCookieOptions(config.SESSION_TTL_HOURS * 3600),
  });
}

function userPayload(user: SessionUser) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

function readSessionToken(req: { cookies?: Record<string, string | undefined> }): string | null {
  return req.cookies?.[SESSION_COOKIE] ?? null;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.post('/api/auth/register', async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) throw invalidRequest();

    // `role` in the body is ignored: registration only creates participants.
    const name = parsed.data.name;
    const email = parsed.data.email.toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);
    const id = newUserId();

    try {
      await pool.query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'participant')`,
        [id, name, email, passwordHash],
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw conflict('email_taken');
      throw err;
    }

    const token = await createSession(id);
    setSessionCookie(reply, token);
    setNoStore(reply);
    reply.code(201);
    return userPayload({ id, name, email, role: 'participant' });
  });

  app.post('/api/auth/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) throw invalidRequest();

    const email = parsed.data.email.toLowerCase();
    const { rows } = await pool.query<{
      id: string;
      name: string;
      email: string;
      role: 'organizer' | 'participant';
      password_hash: string;
    }>('SELECT id, name, email, role, password_hash FROM users WHERE email = $1', [email]);

    const user = rows[0];
    const ok = user ? await verifyPassword(parsed.data.password, user.password_hash) : false;
    if (!user || !ok) throw unauthorized();

    const token = await createSession(user.id);
    setSessionCookie(reply, token);
    setNoStore(reply);
    return userPayload(user);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = readSessionToken(req);
    if (token) await revokeSession(token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    setNoStore(reply);
    reply.code(204);
    return null;
  });

  app.get('/api/auth/me', async (req, reply) => {
    const token = readSessionToken(req);
    const user = token ? await findUserBySessionToken(token) : null;
    if (!user) throw unauthorized();
    setNoStore(reply);
    return userPayload(user);
  });
}
