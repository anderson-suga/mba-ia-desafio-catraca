import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { config } from '../src/config.js';
import {
  setupTestApp,
  closeTestApp,
  resetDatabase,
  pool,
  createOrganizer,
  createPublishedEvent,
  insertTicket,
} from './helpers.js';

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

const API_KEY = config.PARTNER_API_KEY;
const WRONG_KEY = 'not-the-partner-key';
const SESSION_COOKIE = 'catraca_session';

function keyHeaders(key: string | null) {
  return key === null ? {} : { 'x-api-key': key };
}

function partnerGet(url: string, key: string | null = API_KEY) {
  return app.inject({ method: 'GET', url, headers: keyHeaders(key) });
}

function partnerPost(
  url: string,
  payload: unknown,
  opts: { key?: string | null; raw?: string; contentType?: string } = {},
) {
  const key = opts.key === undefined ? API_KEY : opts.key;
  return app.inject({
    method: 'POST',
    url,
    headers: {
      ...keyHeaders(key),
      ...(opts.contentType ? { 'content-type': opts.contentType } : {}),
    },
    ...(opts.raw !== undefined ? { payload: opts.raw } : { payload: payload as object }),
  });
}

async function seededOrganizerId(): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'orga@catraca.dev'`,
  );
  return rows[0].id;
}

async function loginAs(email: string, password: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
  if (!cookie) throw new Error(`missing ${SESSION_COOKIE} cookie`);
  return cookie.value;
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    buyerEmail: 'ana@example.com',
    cardNumber: '4111111111110003',
    ...overrides,
  };
}

async function partnerPurchase(eventId: string, body: unknown = validBody()) {
  return partnerPost(`/api/partner/events/${eventId}/purchases`, body);
}

// CT-F07-01 — every route rejects missing and wrong X-Api-Key with 401.
describe('CT-F07-01 partner API key auth', () => {
  const routes: Array<{ method: 'GET' | 'POST'; url: string }> = [
    { method: 'GET', url: '/api/partner/events' },
    { method: 'POST', url: '/api/partner/events/evt_missing/purchases' },
    { method: 'GET', url: '/api/partner/tickets/tkt_missing' },
  ];

  it('returns 401 unauthorized when X-Api-Key is missing on all three routes', async () => {
    for (const route of routes) {
      const res =
        route.method === 'GET'
          ? await partnerGet(route.url, null)
          : await partnerPost(route.url, validBody(), { key: null });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
    }
  });

  it('returns 401 unauthorized when X-Api-Key is wrong on all three routes', async () => {
    for (const route of routes) {
      const res =
        route.method === 'GET'
          ? await partnerGet(route.url, WRONG_KEY)
          : await partnerPost(route.url, validBody(), { key: WRONG_KEY });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
    }
  });
});

// CT-F07-02 — published events only, exact field set.
describe('CT-F07-02 GET /api/partner/events', () => {
  it('returns only published events with the five exact fields', async () => {
    const organizerId = await seededOrganizerId();
    const publishedId = await createPublishedEvent(organizerId, {
      capacity: 10,
      priceCents: 15000,
    });
    const draftId = await createPublishedEvent(organizerId, {
      capacity: 8,
      priceCents: 9000,
      status: 'draft',
    });
    const cancelledId = await createPublishedEvent(organizerId, {
      capacity: 6,
      priceCents: 7000,
      status: 'cancelled',
    });

    const res = await partnerGet('/api/partner/events');
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<Record<string, unknown>>;
    expect(Array.isArray(body)).toBe(true);

    const ids = body.map((e) => e.id);
    expect(ids).toContain(publishedId);
    expect(ids).not.toContain(draftId);
    expect(ids).not.toContain(cancelledId);

    for (const event of body) {
      expect(Object.keys(event).sort()).toEqual([
        'availableSeats',
        'id',
        'name',
        'priceCents',
        'startsAt',
      ]);
    }

    const published = body.find((e) => e.id === publishedId)!;
    expect(published.name).toBe(`Evento ${publishedId}`);
    expect(typeof published.startsAt).toBe('string');
    expect(published.priceCents).toBe(15000);
    expect(published.availableSeats).toBe(10);
  });
});

// CT-F07-03 — strict error order 422 -> 404 -> 409 -> 202.
describe('CT-F07-03 POST purchases error order', () => {
  it('returns 422 invalid_request for bad card, bad email and missing fields even on nonexistent events', async () => {
    const invalidBodies = [
      validBody({ cardNumber: '123' }),
      validBody({ buyerEmail: 'not-an-email' }),
      { cardNumber: '4111111111110003' },
      { buyerEmail: 'ana@example.com' },
      {},
    ];
    for (const body of invalidBodies) {
      const res = await partnerPurchase('evt_does_not_exist', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(422);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
  });

  it('returns 422 invalid_request for invalid bodies on cancelled and sold-out events', async () => {
    const organizerId = await seededOrganizerId();
    const cancelledId = await createPublishedEvent(organizerId, {
      capacity: 5,
      status: 'cancelled',
    });
    const soldOutId = await createPublishedEvent(organizerId, { capacity: 1 });
    await partnerPurchase(soldOutId, validBody());
    expect((await partnerGet('/api/partner/events')).json()[0].availableSeats).toBe(0);

    for (const eventId of [cancelledId, soldOutId]) {
      for (const body of [
        validBody({ cardNumber: '123' }),
        validBody({ buyerEmail: 'bad' }),
        { buyerEmail: 'ana@example.com' },
      ]) {
        const res = await partnerPurchase(eventId, body);
        expect(res.statusCode, `${eventId} ${JSON.stringify(body)}`).toBe(422);
        expect(res.json()).toEqual({ error: 'invalid_request' });
      }
    }
  });

  it('returns 422 invalid_request for malformed JSON', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5 });
    const res = await partnerPost(`/api/partner/events/${eventId}/purchases`, undefined, {
      raw: '{"buyerEmail": "ana@example.com", "cardNumber": ',
      contentType: 'application/json',
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'invalid_request' });
  });

  it('returns 401 before body parsing when the api key is missing or wrong', async () => {
    const raw = '{"buyerEmail": "ana@example.com", "cardNumber": ';
    for (const key of [null, WRONG_KEY]) {
      const res = await partnerPost('/api/partner/events/evt_any/purchases', undefined, {
        key,
        raw,
        contentType: 'application/json',
      });
      expect(res.statusCode, `key=${key}`).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
    }
  });

  it('returns 404 event_not_available for nonexistent, draft and cancelled events', async () => {
    const organizerId = await seededOrganizerId();
    const draftId = await createPublishedEvent(organizerId, { capacity: 5, status: 'draft' });
    const cancelledId = await createPublishedEvent(organizerId, {
      capacity: 5,
      status: 'cancelled',
    });

    for (const eventId of ['evt_does_not_exist', draftId, cancelledId]) {
      const res = await partnerPurchase(eventId);
      expect(res.statusCode, eventId).toBe(404);
      expect(res.json()).toEqual({ error: 'event_not_available' });
    }
  });

  it('returns 409 sold_out when the event is full', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 1 });
    const first = await partnerPurchase(eventId);
    expect(first.statusCode).toBe(202);

    const res = await partnerPurchase(eventId, validBody({ buyerEmail: 'late@example.com' }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'sold_out' });
  });

  it('returns 202 { ticketId, code, status: pending } for a valid purchase', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 12000 });

    const res = await partnerPurchase(eventId);
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(body.status).toBe('pending');
    expect(Object.keys(body).sort()).toEqual(['code', 'status', 'ticketId']);
    expect(body.ticketId).toMatch(/^tkt_/);
    expect(typeof body.code).toBe('string');
    expect(body.code.length).toBeGreaterThan(0);
  });
});

// CT-F07-04 — R07 burst: 30 concurrent purchases on capacity-5 events, two rounds.
describe('CT-F07-04 concurrent partner purchase burst (R07)', () => {
  const CAPACITY = 5;
  const BURST = 30;

  async function burst(eventId: string) {
    const requests = Array.from({ length: BURST }, (_, i) =>
      partnerPurchase(
        eventId,
        // Slow card (0003): tickets stay pending so seats are not freed mid-test.
        validBody({ buyerEmail: `buyer-${i}@test.dev`, cardNumber: '4111111111110003' }),
      ),
    );
    const responses = await Promise.all(requests);
    return {
      accepted: responses.filter((r) => r.statusCode === 202),
      soldOut: responses.filter((r) => r.statusCode === 409),
      other: responses.filter((r) => r.statusCode !== 202 && r.statusCode !== 409),
    };
  }

  async function round(label: string) {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, {
      capacity: CAPACITY,
      priceCents: 10000,
    });

    const { accepted, soldOut, other } = await burst(eventId);

    expect(other.map((r) => r.statusCode), label).toEqual([]);
    expect(accepted, label).toHaveLength(CAPACITY);
    expect(soldOut, label).toHaveLength(BURST - CAPACITY);
    for (const res of soldOut) {
      expect(res.json()).toEqual({ error: 'sold_out' });
    }
    for (const res of accepted) {
      expect(res.json()).toMatchObject({ status: 'pending' });
    }

    const { rows } = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId],
    );
    expect(rows[0].n, label).toBe(CAPACITY);
  }

  it('round 1: 30 concurrent purchases on a fresh capacity-5 event yield 5x202 and 25x409', async () => {
    await round('round 1');
  });

  it('round 2: a second fresh capacity-5 event repeats the exact 5/25 split', async () => {
    await round('round 2');
  });
});

// CT-F07-05 — cross-channel ticket lookup.
describe('CT-F07-05 GET /api/partner/tickets/:ticketId', () => {
  it('returns tickets bought via storefront and via the partner API', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 10 });

    const token = await loginAs('participante@catraca.dev', 'Part@123');
    const webRes = await app.inject({
      method: 'POST',
      url: `/api/events/${eventId}/purchases`,
      headers: { cookie: `${SESSION_COOKIE}=${token}` },
      payload: { buyerEmail: 'web-buyer@example.com', cardNumber: '4111111111110003' },
    });
    expect(webRes.statusCode).toBe(202);
    const webTicketId = (webRes.json() as { ticketId: string }).ticketId;

    const apiRes = await partnerPurchase(eventId, validBody({ buyerEmail: 'api-buyer@example.com' }));
    expect(apiRes.statusCode).toBe(202);
    const apiTicketId = (apiRes.json() as { ticketId: string }).ticketId;

    for (const [ticketId, label] of [
      [webTicketId, 'storefront'],
      [apiTicketId, 'partner'],
    ] as const) {
      const res = await partnerGet(`/api/partner/tickets/${ticketId}`);
      expect(res.statusCode, label).toBe(200);
      const body = res.json();
      expect(Object.keys(body).sort()).toEqual([
        'checkedIn',
        'code',
        'eventId',
        'status',
        'ticketId',
      ]);
      expect(body.ticketId).toBe(ticketId);
      expect(body.eventId).toBe(eventId);
      expect(typeof body.code).toBe('string');
      expect(body.status).toBe('pending');
      expect(body.checkedIn).toBe(false);
    }

    await insertTicket(eventId, 'confirmed', { checkedIn: true });
    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM tickets WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    const confirmedRes = await partnerGet(`/api/partner/tickets/${rows[0].id}`);
    expect(confirmedRes.statusCode).toBe(200);
    expect(confirmedRes.json()).toMatchObject({
      status: 'confirmed',
      checkedIn: true,
      eventId,
    });
  });

  it('returns 404 ticket_not_found for an unknown id', async () => {
    const res = await partnerGet('/api/partner/tickets/tkt_does_not_exist');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'ticket_not_found' });
  });
});

// CT-F07-06 — partner purchases occupy seats visible in availableSeats.
describe('CT-F07-06 partner purchase occupies storefront seats', () => {
  it('drops availableSeats to 0 on both storefront and partner listings', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 3, priceCents: 5000 });

    const before = await partnerGet('/api/partner/events');
    expect(before.json().find((e: { id: string }) => e.id === eventId).availableSeats).toBe(3);

    for (let i = 0; i < 3; i += 1) {
      const res = await partnerPurchase(
        eventId,
        validBody({ buyerEmail: `seat-${i}@example.com` }),
      );
      expect(res.statusCode, `purchase ${i}`).toBe(202);
    }

    const after = await partnerGet('/api/partner/events');
    const listed = after.json().find((e: { id: string }) => e.id === eventId);
    expect(listed.availableSeats).toBe(0);

    // Storefront uses the same seat math: 0 means "Ingressos esgotados".
    const storefront = await app.inject({ method: 'GET', url: `/api/events/${eventId}` });
    expect(storefront.statusCode).toBe(200);
    expect(storefront.json().availableSeats).toBe(0);

    const soldOut = await partnerPurchase(eventId);
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.json()).toEqual({ error: 'sold_out' });
  });
});
