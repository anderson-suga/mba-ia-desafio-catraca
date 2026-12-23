import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import { setupTestApp, closeTestApp, resetDatabase, pool, createPublishedEvent } from './helpers.js';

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

async function seededOrganizerId(): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'orga@catraca.dev'`,
  );
  return rows[0].id;
}

async function countTickets(eventId: string): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0].n;
}

/**
 * R07: a burst of purchases must never oversell. Seats are reserved at insert
 * time inside the `events ... FOR UPDATE` transaction, so the 5x202 / 25x409
 * split holds regardless of payment-worker timing.
 */
describe('R07 concurrent purchase burst never oversells', () => {
  const CAPACITY = 5;
  const BURST = 30;

  async function burst(eventId: string, token: string) {
    const requests = Array.from({ length: BURST }, (_, i) =>
      app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        ...authHeaders(token),
        payload: {
          buyerEmail: `buyer-${i}@test.dev`,
          // Slow card (0003): keeps tickets pending during the burst so the
          // payment worker cannot free seats mid-test.
          cardNumber: '4111111111110003',
        },
      }),
    );
    const responses = await Promise.all(requests);
    const accepted = responses.filter((r) => r.statusCode === 202);
    const soldOut = responses.filter((r) => r.statusCode === 409);
    const other = responses.filter((r) => r.statusCode !== 202 && r.statusCode !== 409);
    return { accepted, soldOut, other, responses };
  }

  it('event A: 30 concurrent purchases with capacity 5 yield exactly 5 accepted and 25 sold_out', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, {
      capacity: CAPACITY,
      priceCents: 10000,
    });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const { accepted, soldOut, other } = await burst(eventId, token);

    expect(other.map((r) => r.statusCode)).toEqual([]);
    expect(accepted).toHaveLength(CAPACITY);
    expect(soldOut).toHaveLength(BURST - CAPACITY);
    for (const res of soldOut) {
      expect(res.json()).toEqual({ error: 'sold_out' });
    }
    for (const res of accepted) {
      expect(res.json()).toMatchObject({ status: 'pending' });
    }

    expect(await countTickets(eventId)).toBe(CAPACITY);

    const detail = await app.inject({ method: 'GET', url: `/api/events/${eventId}` });
    expect(detail.json().availableSeats).toBe(0);
  });

  it('event B: second burst on a fresh event repeats the exact split', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, {
      capacity: CAPACITY,
      priceCents: 8000,
    });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const { accepted, soldOut, other } = await burst(eventId, token);

    expect(other.map((r) => r.statusCode)).toEqual([]);
    expect(accepted).toHaveLength(CAPACITY);
    expect(soldOut).toHaveLength(BURST - CAPACITY);
    for (const res of soldOut) {
      expect(res.json()).toEqual({ error: 'sold_out' });
    }

    expect(await countTickets(eventId)).toBe(CAPACITY);

    // Codes must be unique across the accepted burst (R09).
    const codes = new Set(accepted.map((r) => (r.json() as { code: string }).code));
    expect(codes.size).toBe(CAPACITY);
  });
});
