import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import {
  setupTestApp,
  closeTestApp,
  resetDatabase,
  pool,
  insertTicket,
  createPublishedEvent,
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

async function userIdByEmail(email: string): Promise<string> {
  const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  expect(rows).toHaveLength(1);
  return rows[0].id as string;
}

/**
 * `insertTicket` always writes channel `'web'`; this flips a ticket to the
 * partner channel so CT-F06-01 can mix both sales channels.
 */
async function insertPartnerTicket(
  eventId: string,
  status: string,
  opts: { priceCents?: number; checkedIn?: boolean } = {},
): Promise<{ id: string; code: string }> {
  const ticket = await insertTicket(eventId, status, opts);
  await pool.query(`UPDATE tickets SET channel = 'partner' WHERE id = $1`, [ticket.id]);
  return ticket;
}

async function fetchDashboard(token: string, eventId: string) {
  return app.inject({
    method: 'GET',
    url: `/api/organizer/events/${eventId}/dashboard`,
    ...authHeaders(token),
  });
}

interface DashboardBody {
  confirmed: number;
  pending: number;
  checkIns: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

async function getDashboard(token: string, eventId: string): Promise<DashboardBody> {
  const res = await fetchDashboard(token, eventId);
  expect(res.statusCode).toBe(200);
  return res.json() as DashboardBody;
}

describe('CT-F06-01 six indicators sum web and partner channel tickets', () => {
  it('returns correct confirmed, pending, checkIns, availableSeats, revenueCents and refunded', async () => {
    const organizerId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerId, { capacity: 10, priceCents: 10000 });

    // web channel
    await insertTicket(eventId, 'confirmed', { priceCents: 10000 });
    await insertTicket(eventId, 'confirmed', { priceCents: 10000, checkedIn: true });
    await insertTicket(eventId, 'pending', { priceCents: 10000 });
    await insertTicket(eventId, 'refunded', { priceCents: 10000 });

    // partner channel
    await insertPartnerTicket(eventId, 'confirmed', { priceCents: 10000 });
    await insertPartnerTicket(eventId, 'pending', { priceCents: 15000 });
    await insertPartnerTicket(eventId, 'declined', { priceCents: 10000 });

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const body = await getDashboard(token, eventId);

    expect(body).toEqual({
      confirmed: 3,
      pending: 2,
      checkIns: 1,
      availableSeats: 5, // capacity 10 - (3 confirmed + 2 pending)
      revenueCents: 30000, // 3 confirmed x snapshot 10000
      refunded: 1,
    });
  });

  it('responds with Cache-Control: no-store', async () => {
    const organizerId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerId);
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await fetchDashboard(token, eventId);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('CT-F06-02 revenue uses historical price snapshot and only confirmed tickets', () => {
  it('sums 2x10000 + 1x15000 = 35000 even after the event price changes', async () => {
    const organizerId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerId, { capacity: 20, priceCents: 10000 });

    // purchases before the price change
    await insertTicket(eventId, 'confirmed', { priceCents: 10000 });
    await insertPartnerTicket(eventId, 'confirmed', { priceCents: 10000 });

    // event price raised — future purchases snapshot the new price
    await pool.query('UPDATE events SET price_cents = 15000 WHERE id = $1', [eventId]);
    await insertTicket(eventId, 'confirmed', { priceCents: 15000 });

    // non-revenue statuses contribute nothing
    await insertTicket(eventId, 'declined', { priceCents: 15000 });
    await insertTicket(eventId, 'pending', { priceCents: 15000 });
    await insertTicket(eventId, 'cancelled', { priceCents: 15000 });
    await insertTicket(eventId, 'refunded', { priceCents: 15000 });

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const body = await getDashboard(token, eventId);

    expect(body.revenueCents).toBe(35000);
    expect(body.confirmed).toBe(3);
    expect(body.pending).toBe(1);
    expect(body.refunded).toBe(1);
    // declined / cancelled never appear in any counter
    expect(body.checkIns).toBe(0);
    expect(body.availableSeats).toBe(20 - (3 + 1));
  });
});

describe('CT-F06-03 checked-in confirmed ticket stays in confirmed and adds to checkIns', () => {
  it('counts checked-in ticket in both confirmed and checkIns', async () => {
    const organizerId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerId, { capacity: 5 });

    await insertTicket(eventId, 'confirmed', { checkedIn: true });
    await insertTicket(eventId, 'confirmed', { checkedIn: false });

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const body = await getDashboard(token, eventId);

    expect(body.confirmed).toBe(2);
    expect(body.checkIns).toBe(1);
    expect(body.revenueCents).toBe(20000);
    expect(body.availableSeats).toBe(3);
  });
});

describe('CT-F06-04 cancelled event dashboard', () => {
  it('zeroes availableSeats/confirmed/pending/checkIns/revenue and keeps refunded of previously confirmed', async () => {
    const organizerId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerId, { capacity: 8, priceCents: 10000 });

    const checkedIn = await insertTicket(eventId, 'confirmed', { checkedIn: true });
    const confirmed = await insertTicket(eventId, 'confirmed', { priceCents: 15000 });
    await insertTicket(eventId, 'pending', { priceCents: 10000 });
    await insertTicket(eventId, 'declined', { priceCents: 10000 });

    // Simulate R11 cancellation (F05 runs in parallel): confirmed -> refunded,
    // pending -> cancelled, event status -> cancelled.
    await pool.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [
      eventId,
    ]);
    await pool.query(
      `UPDATE tickets SET status = 'refunded' WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    await pool.query(
      `UPDATE tickets SET status = 'cancelled' WHERE event_id = $1 AND status = 'pending'`,
      [eventId],
    );

    // previously-confirmed tickets must be the refunded ones
    const { rows: refundedRows } = await pool.query(
      `SELECT id FROM tickets WHERE event_id = $1 AND status = 'refunded' ORDER BY id`,
      [eventId],
    );
    expect(refundedRows.map((r: { id: string }) => r.id)).toEqual(
      [checkedIn.id, confirmed.id].sort(),
    );

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const body = await getDashboard(token, eventId);

    expect(body).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenueCents: 0,
      refunded: 2,
    });
  });

  it('availableSeats is 0 for a cancelled event even with leftover occupancy', async () => {
    const organizerId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerId, { capacity: 8 });
    await insertTicket(eventId, 'pending');
    await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [eventId]);

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const body = await getDashboard(token, eventId);
    expect(body.availableSeats).toBe(0);
  });
});

describe('CT-F06-05 isolation: organizer B, participant and visitor are blocked without data', () => {
  it('organizer B gets 404 with no metric fields on organizer A dashboard', async () => {
    const organizerAId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerAId, { capacity: 5 });
    await insertTicket(eventId, 'confirmed', { priceCents: 12345 });

    const tokenB = await loginAs('orgb@catraca.dev', 'OrgB@123');
    const res = await fetchDashboard(tokenB, eventId);

    expect(res.statusCode).toBe(404);
    const body = res.json() as Record<string, unknown>;
    expect(body).toEqual({ error: 'not_found' });
    for (const key of ['confirmed', 'pending', 'checkIns', 'availableSeats', 'revenueCents', 'refunded']) {
      expect(body).not.toHaveProperty(key);
    }
    expect(res.body).not.toContain('12345');
    expect(res.body).not.toContain('revenueCents');
    expect(res.body).not.toContain('confirmed');
  });

  it('participant gets 403 with no metric fields', async () => {
    const organizerAId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerAId);
    await insertTicket(eventId, 'confirmed', { priceCents: 12345 });

    const token = await loginAs('participante@catraca.dev', 'Part@123');
    const res = await fetchDashboard(token, eventId);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'forbidden' });
    expect(res.body).not.toContain('revenueCents');
    expect(res.body).not.toContain('12345');
  });

  it('visitor gets 401 with no metric fields', async () => {
    const organizerAId = await userIdByEmail('orga@catraca.dev');
    const eventId = await createPublishedEvent(organizerAId);
    await insertTicket(eventId, 'confirmed', { priceCents: 12345 });

    const res = await app.inject({
      method: 'GET',
      url: `/api/organizer/events/${eventId}/dashboard`,
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
    expect(res.body).not.toContain('revenueCents');
    expect(res.body).not.toContain('12345');
  });
});
