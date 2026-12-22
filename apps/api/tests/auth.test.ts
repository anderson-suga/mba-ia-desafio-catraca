import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import { setupTestApp, closeTestApp, resetDatabase, pool } from './helpers.js';
import { SEED_USERS } from '../src/scripts/seed.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestApp();
});

afterAll(async () => {
  await closeTestApp(app);
  await pool.end();
});

beforeEach(async () => {
  await resetDatabase();
});

const SESSION_COOKIE = 'catraca_session';

function getSessionCookie(res: InjectResponse) {
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
  if (!cookie) throw new Error(`missing ${SESSION_COOKIE} cookie`);
  return cookie;
}

function authHeaders(token: string) {
  return { cookies: { [SESSION_COOKIE]: token } };
}

async function loginAs(email: string, password: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  });
  expect(res.statusCode).toBe(200);
  return getSessionCookie(res).value;
}

describe('CT-F01-01 register/login/me/logout', () => {
  it('register creates a participant, sets session cookie and me persists', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Ana Silva', email: 'ana@example.com', password: 'senha-forte-1' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({
      name: 'Ana Silva',
      email: 'ana@example.com',
      role: 'participant',
    });
    expect(body.id).toMatch(/^usr_/);

    const cookie = getSessionCookie(res);
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      ...authHeaders(cookie.value),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      id: body.id,
      name: 'Ana Silva',
      email: 'ana@example.com',
      role: 'participant',
    });
  });

  it('login round-trip persists session and logout invalidates it', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Bruno Costa', email: 'bruno@example.com', password: 'senha-forte-2' },
    });
    expect(reg.statusCode).toBe(201);
    const userId = reg.json().id as string;
    const regToken = getSessionCookie(reg).value;

    // login again (new session) with the registered credentials
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'bruno@example.com', password: 'senha-forte-2' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json()).toMatchObject({ id: userId, role: 'participant' });
    const loginToken = getSessionCookie(login).value;

    // both sessions resolve the same user (cookie round-trip via inject)
    const meReg = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      ...authHeaders(regToken),
    });
    expect(meReg.statusCode).toBe(200);
    expect(meReg.json().id).toBe(userId);

    const meLogin = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      ...authHeaders(loginToken),
    });
    expect(meLogin.statusCode).toBe(200);
    expect(meLogin.json().id).toBe(userId);

    // logout invalidates only the presented session
    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      ...authHeaders(loginToken),
    });
    expect([200, 204]).toContain(logout.statusCode);

    const meAfterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      ...authHeaders(loginToken),
    });
    expect(meAfterLogout.statusCode).toBe(401);
    expect(meAfterLogout.json()).toEqual({ error: 'unauthorized' });

    // the other session is still valid
    const meOther = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      ...authHeaders(regToken),
    });
    expect(meOther.statusCode).toBe(200);
  });

  it('wrong credentials return 401 unauthorized', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Carla', email: 'carla@example.com', password: 'senha-forte-3' },
    });

    const badPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'carla@example.com', password: 'errada-123' },
    });
    expect(badPassword.statusCode).toBe(401);
    expect(badPassword.json()).toEqual({ error: 'unauthorized' });

    const unknownEmail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'nobody@example.com', password: 'senha-forte-3' },
    });
    expect(unknownEmail.statusCode).toBe(401);
    expect(unknownEmail.json()).toEqual({ error: 'unauthorized' });
  });

  it('me returns 401 without a valid session cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });
});

describe('CT-F01-02 seed logins and organizer registration is impossible', () => {
  it('seed organizers A, B and participant can log in', async () => {
    for (const user of SEED_USERS) {
      const token = await loginAs(user.email, user.password);
      const me = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        ...authHeaders(token),
      });
      expect(me.statusCode).toBe(200);
      expect(me.json()).toMatchObject({
        email: user.email,
        name: user.name,
        role: user.role,
      });
    }
  });

  it('register with role=organizer in the body still creates a participant', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Invasor',
        email: 'invasor@example.com',
        password: 'senha-forte-4',
        role: 'organizer',
      },
    });
    // accepted as participant, or rejected — never an organizer
    if (res.statusCode === 201) {
      expect(res.json().role).toBe('participant');
      const { rows } = await pool.query('SELECT role FROM users WHERE email = $1', [
        'invasor@example.com',
      ]);
      expect(rows[0]?.role).toBe('participant');
    } else {
      expect([403, 422]).toContain(res.statusCode);
      const { rows } = await pool.query('SELECT role FROM users WHERE email = $1', [
        'invasor@example.com',
      ]);
      expect(rows).toHaveLength(0);
    }
  });

  it('email is unique case-insensitive and stored lowercase', async () => {
    const first = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Dup', email: 'Dup@Example.COM', password: 'senha-forte-5' },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().email).toBe('dup@example.com');

    const second = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Dup2', email: 'dup@example.com', password: 'senha-forte-6' },
    });
    expect(second.statusCode).toBe(409);

    // case-insensitive login works
    const token = await loginAs('DUP@example.com', 'senha-forte-5');
    expect(token).toBeTruthy();
  });

  it('there is no organizer registration endpoint', async () => {
    const get = await app.inject({ method: 'GET', url: '/api/auth/register-organizer' });
    expect(get.statusCode).toBe(404);

    const post = await app.inject({
      method: 'POST',
      url: '/api/auth/register-organizer',
      payload: { name: 'X', email: 'x@example.com', password: 'senha-forte-7' },
    });
    expect(post.statusCode).toBe(404);

    const alt = await app.inject({
      method: 'POST',
      url: '/api/auth/register/organizer',
      payload: { name: 'X', email: 'x@example.com', password: 'senha-forte-7' },
    });
    expect(alt.statusCode).toBe(404);
  });
});

describe('CT-F01-03 organizer RBAC', () => {
  it('visitor gets 401 on /api/organizer/*', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/organizer/events' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });

  it('logged-in participant gets 403 on /api/organizer/*', async () => {
    const token = await loginAs('participante@catraca.dev', 'Part@123');
    const res = await app.inject({
      method: 'GET',
      url: '/api/organizer/events',
      ...authHeaders(token),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'forbidden' });
  });

  it('organizer gets 200 on /api/organizer/events', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await app.inject({
      method: 'GET',
      url: '/api/organizer/events',
      ...authHeaders(token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('organizer B also passes requireOrganizer', async () => {
    const token = await loginAs('orgb@catraca.dev', 'OrgB@123');
    const res = await app.inject({
      method: 'GET',
      url: '/api/organizer/events',
      ...authHeaders(token),
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('CT-F01-04 cookie flags and cache headers', () => {
  it('session Set-Cookie is HttpOnly with SameSite=Lax and Path=/', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Cookie', email: 'cookie@example.com', password: 'senha-forte-8' },
    });
    expect(res.statusCode).toBe(201);
    const cookie = getSessionCookie(res);
    expect(cookie.httpOnly).toBe(true);
    expect(String(cookie.path ?? '/')).toBe('/');
    expect(String(cookie.sameSite ?? '').toLowerCase()).toBe('lax');

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'cookie@example.com', password: 'senha-forte-8' },
    });
    expect(getSessionCookie(login).httpOnly).toBe(true);

    const setCookieHeader = res.headers['set-cookie'];
    const raw = Array.isArray(setCookieHeader) ? setCookieHeader.join(';') : String(setCookieHeader ?? '');
    expect(raw.toLowerCase()).toContain('httponly');
  });

  it('all /api/auth/* responses include Cache-Control: no-store', async () => {
    const requests: Array<{ method: 'GET' | 'POST'; url: string; payload?: unknown }> = [
      { method: 'GET', url: '/api/auth/me' },
      { method: 'POST', url: '/api/auth/logout' },
      {
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'orga@catraca.dev', password: 'OrgA@123' },
      },
      {
        method: 'POST',
        url: '/api/auth/register',
        payload: { name: 'Cache', email: 'cache@example.com', password: 'senha-forte-9' },
      },
    ];

    for (const req of requests) {
      const res = await app.inject({
        method: req.method,
        url: req.url,
        ...(req.payload !== undefined ? { payload: req.payload } : {}),
      });
      expect(res.headers['cache-control'], `${req.method} ${req.url}`).toBe('no-store');
    }
  });
});
