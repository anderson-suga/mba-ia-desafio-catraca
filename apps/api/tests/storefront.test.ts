import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import { TICKET_STATUS_LABELS } from '@catraca/shared';
import {
  setupTestApp,
  closeTestApp,
  resetDatabase,
  pool,
  createPublishedEvent,
  insertTicket,
} from './helpers.js';
import { startPaymentWorker } from '../src/modules/gateway/worker.js';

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

async function purchaseAs(
  token: string | null,
  eventId: string,
  cardNumber: string,
  buyerEmail?: string,
) {
  return app.inject({
    method: 'POST',
    url: `/api/events/${eventId}/purchases`,
    ...(token ? authHeaders(token) : {}),
    payload: buyerEmail ? { buyerEmail, cardNumber } : { cardNumber },
  });
}

async function availableSeats(eventId: string): Promise<number> {
  const res = await app.inject({ method: 'GET', url: `/api/events/${eventId}` });
  expect(res.statusCode).toBe(200);
  return (res.json() as { availableSeats: number }).availableSeats;
}

async function ticketStatus(ticketId: string): Promise<string> {
  const { rows } = await pool.query<{ status: string }>(
    'SELECT status FROM tickets WHERE id = $1',
    [ticketId],
  );
  return rows[0]?.status ?? 'missing';
}

async function waitForTicketStatus(
  ticketId: string,
  expected: string,
  timeoutMs = 5000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last = await ticketStatus(ticketId);
  while (last !== expected) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${expected}, last status=${last}`);
    }
    await new Promise((r) => setTimeout(r, 25));
    last = await ticketStatus(ticketId);
  }
  return last;
}

describe('CT-F03-01 vitrine lists only published events', () => {
  it('GET /api/events returns published only (no draft) with availableSeats', async () => {
    const organizerId = await seededOrganizerId();
    const published = await createPublishedEvent(organizerId, { capacity: 10, priceCents: 12345 });
    const draft = await createPublishedEvent(organizerId, {
      capacity: 4,
      priceCents: 5000,
      status: 'draft',
    });
    const cancelled = await createPublishedEvent(organizerId, {
      capacity: 4,
      priceCents: 5000,
      status: 'cancelled',
    });
    await insertTicket(published, 'confirmed');
    await insertTicket(published, 'pending');

    const res = await app.inject({ method: 'GET', url: '/api/events' });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Array<Record<string, unknown>>;
    expect(list.map((e) => e.id)).toEqual([published]);
    expect(list[0]).toMatchObject({
      id: published,
      capacity: 10,
      priceCents: 12345,
      availableSeats: 8,
    });
    expect(list[0]).toHaveProperty('name');
    expect(list[0]).toHaveProperty('startsAt');
    expect(list[0]).toHaveProperty('location');
    expect(list.some((e) => e.id === draft)).toBe(false);
    expect(list.some((e) => e.id === cancelled)).toBe(false);

    const detail = await app.inject({ method: 'GET', url: `/api/events/${published}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id: published,
      status: 'published',
      availableSeats: 8,
    });

    for (const hidden of [draft, cancelled]) {
      const hiddenRes = await app.inject({ method: 'GET', url: `/api/events/${hidden}` });
      expect(hiddenRes.statusCode).toBe(404);
    }
  });
});

describe('CT-F03-02 logged-in participant purchase is immediate and pending', () => {
  it('creates one pending ticket, reduces availableSeats and shows in my-tickets', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 15000 });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const started = Date.now();
    const res = await purchaseAs(token, eventId, '4111111111110003');
    const elapsed = Date.now() - started;

    // R06: the response never waits for the simulated gateway.
    expect(elapsed).toBeLessThan(1000);
    expect(res.statusCode).toBe(202);
    const body = res.json() as { ticketId: string; code: string; status: string };
    expect(body.status).toBe('pending');
    expect(body.ticketId).toMatch(/^tkt_/);
    expect(body.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ2345679]{8}$/);

    // Seat is occupied right away by the pending ticket (R05/R06).
    expect(await availableSeats(eventId)).toBe(4);

    const mine = await app.inject({
      method: 'GET',
      url: '/api/my-tickets',
      ...authHeaders(token),
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.headers['cache-control']).toBe('no-store');
    const tickets = mine.json() as Array<Record<string, unknown>>;
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      code: body.code,
      eventId,
      status: 'pending',
      priceCents: 15000,
      checkedIn: false,
    });
    expect(tickets[0].eventName).toBeTruthy();

    // R03: price snapshot taken at purchase time.
    const { rows } = await pool.query<{ price_cents: number; card_last4: string; user_id: string }>(
      'SELECT price_cents, card_last4, user_id FROM tickets WHERE id = $1',
      [body.ticketId],
    );
    expect(rows[0].price_cents).toBe(15000);
    expect(rows[0].card_last4).toBe('0003');
    expect(rows[0].user_id).toBeTruthy();
  });
});

describe('CT-F03-03 simulated gateway outcomes and invalid card', () => {
  let stopWorker: () => void;

  beforeAll(() => {
    // Test env delays come from GATEWAY_* (fast 50-100 ms, slow 300-400 ms).
    stopWorker = startPaymentWorker();
  });

  afterAll(() => {
    stopWorker();
  });

  it('card 0001 confirms within 5s; 0002 declines and frees the seat', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 3, priceCents: 10000 });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const approved = await purchaseAs(token, eventId, '4111111111110001');
    expect(approved.statusCode).toBe(202);
    const approvedId = (approved.json() as { ticketId: string }).ticketId;

    const declined = await purchaseAs(token, eventId, '4111111111110002');
    expect(declined.statusCode).toBe(202);
    const declinedId = (declined.json() as { ticketId: string }).ticketId;

    expect(await availableSeats(eventId)).toBe(1);

    await waitForTicketStatus(approvedId, 'confirmed', 5000);
    await waitForTicketStatus(declinedId, 'declined', 5000);

    // declined frees its seat; confirmed keeps occupying one (R05/R08).
    expect(await availableSeats(eventId)).toBe(2);
  });

  it('cards 0003/0004 stay pending before the slow window and resolve later', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 4, priceCents: 10000 });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const slowApprove = await purchaseAs(token, eventId, '4111111111110003');
    const slowDecline = await purchaseAs(token, eventId, '4111111111110004');
    expect(slowApprove.statusCode).toBe(202);
    expect(slowDecline.statusCode).toBe(202);
    const approveId = (slowApprove.json() as { ticketId: string }).ticketId;
    const declineId = (slowDecline.json() as { ticketId: string }).ticketId;

    // Still inside the configured slow window (300-400 ms in tests).
    expect(await ticketStatus(approveId)).toBe('pending');
    expect(await ticketStatus(declineId)).toBe('pending');

    await waitForTicketStatus(approveId, 'confirmed', 5000);
    await waitForTicketStatus(declineId, 'declined', 5000);
    expect(await availableSeats(eventId)).toBe(3);
  });

  it('other 16-digit cards decline and free the seat', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 2, priceCents: 10000 });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const res = await purchaseAs(token, eventId, '4111111111119999');
    expect(res.statusCode).toBe(202);
    const ticketId = (res.json() as { ticketId: string }).ticketId;

    await waitForTicketStatus(ticketId, 'declined', 5000);
    expect(await availableSeats(eventId)).toBe(2);
  });

  it('card "123" is rejected with 422 and creates no ticket row', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 2, priceCents: 10000 });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const res = await purchaseAs(token, eventId, '123');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'invalid_request' });

    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(rows).toHaveLength(0);
    expect(await availableSeats(eventId)).toBe(2);
  });
});

describe('CT-F03-04 sold out when no seats remain (including pending)', () => {
  it('returns 409 sold_out and creates nothing when occupied >= capacity', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 2, priceCents: 10000 });
    await insertTicket(eventId, 'pending');
    await insertTicket(eventId, 'confirmed');

    const list = await app.inject({ method: 'GET', url: '/api/events' });
    const item = (list.json() as Array<{ id: string; availableSeats: number }>).find(
      (e) => e.id === eventId,
    );
    expect(item?.availableSeats).toBe(0);

    const token = await loginAs('participante@catraca.dev', 'Part@123');
    const res = await purchaseAs(token, eventId, '4111111111110001');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'sold_out' });

    const { rows } = await pool.query('SELECT id FROM tickets WHERE event_id = $1', [eventId]);
    expect(rows).toHaveLength(2);
  });
});

describe('CT-F03-05 unique codes, my-tickets contents and visitor block', () => {
  it('each purchase gets a unique code and my-tickets shows event, pt-BR status and code', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, {
      capacity: 5,
      priceCents: 20000,
    });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const first = await purchaseAs(token, eventId, '4111111111110003');
    const second = await purchaseAs(token, eventId, '4111111111110003');
    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(202);
    const firstBody = first.json() as { code: string };
    const secondBody = second.json() as { code: string };
    expect(firstBody.code).not.toBe(secondBody.code);

    const mine = await app.inject({
      method: 'GET',
      url: '/api/my-tickets',
      ...authHeaders(token),
    });
    expect(mine.statusCode).toBe(200);
    const tickets = mine.json() as Array<{
      code: string;
      status: string;
      eventName: string;
      eventId: string;
    }>;
    expect(tickets).toHaveLength(2);
    const codes = tickets.map((t) => t.code).sort();
    expect(codes).toEqual([firstBody.code, secondBody.code].sort());
    for (const ticket of tickets) {
      expect(ticket.eventId).toBe(eventId);
      expect(ticket.eventName).toBeTruthy();
      expect(ticket.status).toBe('pending');
    }

    // UI labels are pt-BR (R09); the API keeps English status values.
    expect(TICKET_STATUS_LABELS.pending).toBe('pendente');
    expect(TICKET_STATUS_LABELS.confirmed).toBe('confirmado');
    expect(TICKET_STATUS_LABELS.declined).toBe('recusado');
    expect(TICKET_STATUS_LABELS.cancelled).toBe('cancelado');
    expect(TICKET_STATUS_LABELS.refunded).toBe('estornado');
  });

  it('visitor purchase attempt gets 401 and creates no ticket', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });

    const res = await purchaseAs(null, eventId, '4111111111110001');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });

    const { rows } = await pool.query('SELECT id FROM tickets WHERE event_id = $1', [eventId]);
    expect(rows).toHaveLength(0);
  });

  it('buyerEmail defaults to the session user when omitted', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });
    const token = await loginAs('participante@catraca.dev', 'Part@123');

    const res = await purchaseAs(token, eventId, '4111111111110001');
    expect(res.statusCode).toBe(202);
    const ticketId = (res.json() as { ticketId: string }).ticketId;

    const { rows } = await pool.query<{ buyer_email: string }>(
      'SELECT buyer_email FROM tickets WHERE id = $1',
      [ticketId],
    );
    expect(rows[0].buyer_email).toBe('participante@catraca.dev');
  });
});

describe('CT-F03-06 capacity cannot drop below pending + confirmed', () => {
  it('PATCH capacity below occupied seats is rejected by the owner', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });
    await insertTicket(eventId, 'pending');
    await insertTicket(eventId, 'confirmed');

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${eventId}`,
      ...authHeaders(token),
      payload: { capacity: 1 },
    });
    expect([409, 422]).toContain(res.statusCode);
    expect(['conflict', 'invalid_request']).toContain(res.json().error);

    const { rows } = await pool.query<{ capacity: number }>(
      'SELECT capacity FROM events WHERE id = $1',
      [eventId],
    );
    expect(rows[0].capacity).toBe(5);
  });
});
