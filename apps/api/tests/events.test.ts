import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import { setupTestApp, closeTestApp, resetDatabase, pool, insertTicket } from './helpers.js';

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

function futureIso(days = 1): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function pastIso(days = 1): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function validEventBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Show de Teste',
    startsAt: futureIso(7),
    location: 'Auditório Central',
    capacity: 50,
    priceCents: 10000,
    ...overrides,
  };
}

async function createEventAs(token: string, overrides: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/organizer/events',
    ...authHeaders(token),
    payload: validEventBody(overrides),
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; status: string; priceCents: number; capacity: number };
}

describe('CT-F02-01 startsAt must be future on create and edit', () => {
  it('creating an event with startsAt yesterday is rejected with 422', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await app.inject({
      method: 'POST',
      url: '/api/organizer/events',
      ...authHeaders(token),
      payload: validEventBody({ startsAt: pastIso(1) }),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'invalid_request' });

    const { rows } = await pool.query('SELECT id FROM events');
    expect(rows).toHaveLength(0);
  });

  it('patching startsAt to a past date is rejected with 422', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const original = validEventBody();
    const created = await createEventAs(token, original);

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { startsAt: pastIso(2) },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'invalid_request' });

    const { rows } = await pool.query('SELECT starts_at FROM events WHERE id = $1', [created.id]);
    expect(new Date(rows[0].starts_at).getTime()).toBe(Date.parse(original.startsAt));
  });

  it('invalid payload fields are rejected with 422', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const cases: Array<Record<string, unknown>> = [
      validEventBody({ name: '' }),
      validEventBody({ location: '   ' }),
      validEventBody({ capacity: 0 }),
      validEventBody({ capacity: 1.5 }),
      validEventBody({ priceCents: 0 }),
      validEventBody({ priceCents: -100 }),
      validEventBody({ startsAt: 'not-a-date' }),
    ];
    for (const payload of cases) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        ...authHeaders(token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(422);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
  });
});

describe('CT-F02-02 events are born draft until published', () => {
  it('created event is draft and publish flips it to published', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const payload = validEventBody();

    const created = await app.inject({
      method: 'POST',
      url: '/api/organizer/events',
      ...authHeaders(token),
      payload,
    });
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body).toMatchObject({
      name: 'Show de Teste',
      location: 'Auditório Central',
      capacity: 50,
      priceCents: 10000,
      status: 'draft',
    });
    expect(body.id).toMatch(/^evt_/);
    expect(body.startsAt).toBe(payload.startsAt);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/organizer/events/${body.id}`,
      ...authHeaders(token),
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().status).toBe('draft');

    // Draft must not appear in any public listing (F03 owns GET /api/events).
    const publicList = await app.inject({ method: 'GET', url: '/api/events' });
    if (publicList.statusCode === 200) {
      const items = publicList.json() as Array<{ id: string }>;
      expect(items.some((e) => e.id === body.id)).toBe(false);
    } else {
      expect(publicList.statusCode).toBe(404);
    }

    const published = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${body.id}/publish`,
      ...authHeaders(token),
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().status).toBe('published');

    // Publish is one-way for draft → published.
    const again = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${body.id}/publish`,
      ...authHeaders(token),
    });
    expect([409, 422]).toContain(again.statusCode);
    expect(again.json().error).toBeTruthy();
    expect(again.json()).not.toHaveProperty('name');
  });

  it('organizer list returns own events newest first with list fields', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const first = await createEventAs(token, { name: 'Primeiro' });
    const second = await createEventAs(token, { name: 'Segundo' });

    const res = await app.inject({
      method: 'GET',
      url: '/api/organizer/events',
      ...authHeaders(token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const list = res.json() as Array<Record<string, unknown>>;
    expect(list).toHaveLength(2);
    expect(list.map((e) => e.id)).toEqual([second.id, first.id]);
    for (const item of list) {
      expect(item).toHaveProperty('id');
      expect(item).toHaveProperty('name');
      expect(item).toHaveProperty('startsAt');
      expect(item).toHaveProperty('location');
      expect(item).toHaveProperty('capacity');
      expect(item).toHaveProperty('priceCents');
      expect(item).toHaveProperty('status');
    }
  });
});

describe('CT-F02-03 capacity vs occupied seats and price snapshot', () => {
  it('rejects capacity below pending+confirmed and accepts increase/equal', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const created = await createEventAs(token, { capacity: 5, priceCents: 10000 });

    await insertTicket(created.id, 'pending');
    await insertTicket(created.id, 'confirmed');
    await insertTicket(created.id, 'confirmed');
    // declined / cancelled must not occupy seats
    await insertTicket(created.id, 'declined');
    await insertTicket(created.id, 'cancelled');
    await insertTicket(created.id, 'refunded');

    const tooLow = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { capacity: 2 },
    });
    expect([409, 422]).toContain(tooLow.statusCode);
    expect(['conflict', 'invalid_request']).toContain(tooLow.json().error);

    const equal = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { capacity: 3 },
    });
    expect(equal.statusCode).toBe(200);
    expect(equal.json().capacity).toBe(3);

    const increase = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { capacity: 20 },
    });
    expect(increase.statusCode).toBe(200);
    expect(increase.json().capacity).toBe(20);
  });

  it('changing price does not alter existing tickets price_cents', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const created = await createEventAs(token, { capacity: 10, priceCents: 10000 });

    const ticket = await insertTicket(created.id, 'confirmed', { priceCents: 10000 });
    await insertTicket(created.id, 'pending', { priceCents: 8000 });

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { priceCents: 25000 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().priceCents).toBe(25000);

    const { rows } = await pool.query(
      'SELECT id, price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at',
      [created.id],
    );
    expect(rows).toHaveLength(2);
    const byId = Object.fromEntries(rows.map((r: { id: string; price_cents: number }) => [r.id, r.price_cents]));
    expect(byId[ticket.id]).toBe(10000);
    expect(Object.values(byId).sort((a, b) => a - b)).toEqual([8000, 10000]);
  });
});

describe('CT-F02-04 owner can fetch and manage own event', () => {
  it('GET /api/organizer/events/:id returns the event for its owner', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const created = await createEventAs(token, { name: 'Meu Evento' });

    const res = await app.inject({
      method: 'GET',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toMatchObject({
      id: created.id,
      name: 'Meu Evento',
      status: 'draft',
    });
  });

  it('PATCH updates fields and publish transitions draft to published', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const created = await createEventAs(token);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { name: 'Nome Novo', location: 'Outro Local', capacity: 80, priceCents: 15000 },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({
      name: 'Nome Novo',
      location: 'Outro Local',
      capacity: 80,
      priceCents: 15000,
      status: 'draft',
    });

    const published = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${created.id}/publish`,
      ...authHeaders(token),
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().status).toBe('published');
  });

  it('cancelled events cannot be edited or republished', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const created = await createEventAs(token);
    await pool.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [
      created.id,
    ]);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${created.id}`,
      ...authHeaders(token),
      payload: { name: 'Tentativa' },
    });
    expect([409, 422]).toContain(patch.statusCode);
    expect(patch.json()).not.toHaveProperty('name');

    const publish = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${created.id}/publish`,
      ...authHeaders(token),
    });
    expect([409, 422]).toContain(publish.statusCode);
    expect(publish.json()).not.toHaveProperty('name');
  });
});

describe('CT-F02-05 organizer isolation and RBAC (R13)', () => {
  it('organizer B cannot see or fetch/patch A\'s event', async () => {
    const tokenA = await loginAs('orga@catraca.dev', 'OrgA@123');
    const tokenB = await loginAs('orgb@catraca.dev', 'OrgB@123');
    const createdA = await createEventAs(tokenA, { name: 'Segredo do A' });

    const listB = await app.inject({
      method: 'GET',
      url: '/api/organizer/events',
      ...authHeaders(tokenB),
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json()).toEqual([]);

    for (const req of [
      { method: 'GET' as const, url: `/api/organizer/events/${createdA.id}` },
      {
        method: 'PATCH' as const,
        url: `/api/organizer/events/${createdA.id}`,
        payload: { name: 'Invadido' },
      },
      { method: 'POST' as const, url: `/api/organizer/events/${createdA.id}/publish` },
    ]) {
      const res = await app.inject({
        method: req.method,
        url: req.url,
        ...authHeaders(tokenB),
        ...(req.payload !== undefined ? { payload: req.payload } : {}),
      });
      expect(res.statusCode, `${req.method} ${req.url}`).toBe(404);
      expect(res.json()).toEqual({ error: 'not_found' });
      const raw = res.payload ?? res.body ?? '';
      expect(String(raw)).not.toContain('Segredo do A');
      expect(String(raw)).not.toContain(createdA.id);
    }

    const { rows } = await pool.query('SELECT name, status FROM events WHERE id = $1', [createdA.id]);
    expect(rows[0]).toMatchObject({ name: 'Segredo do A', status: 'draft' });
  });

  it('participant gets 403 and visitor gets 401 on organizer event routes', async () => {
    const tokenA = await loginAs('orga@catraca.dev', 'OrgA@123');
    const createdA = await createEventAs(tokenA);
    const tokenP = await loginAs('participante@catraca.dev', 'Part@123');

    const urls = [
      '/api/organizer/events',
      `/api/organizer/events/${createdA.id}`,
      `/api/organizer/events/${createdA.id}/publish`,
    ];

    for (const url of urls) {
      const asParticipant = await app.inject({
        method: url.endsWith('/publish') ? 'POST' : 'GET',
        url,
        ...authHeaders(tokenP),
      });
      expect(asParticipant.statusCode, `participant ${url}`).toBe(403);
      expect(asParticipant.json()).toEqual({ error: 'forbidden' });

      const asVisitor = await app.inject({
        method: url.endsWith('/publish') ? 'POST' : 'GET',
        url,
      });
      expect(asVisitor.statusCode, `visitor ${url}`).toBe(401);
      expect(asVisitor.json()).toEqual({ error: 'unauthorized' });
    }

    const patchParticipant = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${createdA.id}`,
      ...authHeaders(tokenP),
      payload: { name: 'X' },
    });
    expect(patchParticipant.statusCode).toBe(403);

    const patchVisitor = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${createdA.id}`,
      payload: { name: 'X' },
    });
    expect(patchVisitor.statusCode).toBe(401);
  });

  it('all organizer event responses send Cache-Control: no-store', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const created = await createEventAs(token);

    const requests: Array<{ method: 'GET' | 'POST' | 'PATCH'; url: string; payload?: unknown }> = [
      { method: 'GET', url: '/api/organizer/events' },
      { method: 'GET', url: `/api/organizer/events/${created.id}` },
      {
        method: 'PATCH',
        url: `/api/organizer/events/${created.id}`,
        payload: { name: 'Cache' },
      },
      { method: 'POST', url: `/api/organizer/events/${created.id}/publish` },
      { method: 'POST', url: '/api/organizer/events', payload: validEventBody({ name: 'Novo' }) },
    ];

    for (const req of requests) {
      const res = await app.inject({
        method: req.method,
        url: req.url,
        ...authHeaders(token),
        ...(req.payload !== undefined ? { payload: req.payload } : {}),
      });
      expect(res.headers['cache-control'], `${req.method} ${req.url}`).toBe('no-store');
    }
  });
});
