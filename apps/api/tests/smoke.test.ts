import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db/pool.js';
import { setupTestApp, closeTestApp } from './helpers.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { generateTicketCode } from '../src/lib/ids.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestApp();
});

afterAll(async () => {
  await closeTestApp(app);
  await pool.end();
});

describe('smoke', () => {
  it('health returns ok with db ready', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: true });
  });

  it('unknown api route returns json 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not_found' });
  });

  it('password hash round-trips', async () => {
    const hash = await hashPassword('secret-123');
    expect(await verifyPassword('secret-123', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('ticket codes are 8 unambiguous chars', () => {
    const code = generateTicketCode();
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ2345679]{8}$/);
  });

  it('seed is idempotent and creates 2 organizers + 1 participant', async () => {
    const { rows } = await pool.query('SELECT role, count(*)::int AS n FROM users GROUP BY role');
    const byRole = Object.fromEntries(rows.map((r: { role: string; n: number }) => [r.role, r.n]));
    expect(byRole.organizer).toBe(2);
    expect(byRole.participant).toBe(1);
  });
});
