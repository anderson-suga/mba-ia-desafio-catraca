import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import {
  setupTestApp,
  closeTestApp,
  resetDatabase,
  pool,
  createPublishedEvent,
  insertTicket,
  insertPendingWithJob,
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

async function seededOrganizerId(email = 'orga@catraca.dev'): Promise<string> {
  const { rows } = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    email,
  ]);
  return rows[0].id;
}

function cancelAs(token: string | null, eventId: string) {
  return app.inject({
    method: 'POST',
    url: `/api/organizer/events/${eventId}/cancel`,
    ...(token ? authHeaders(token) : {}),
  });
}

async function purchaseAs(token: string | null, eventId: string, cardNumber: string) {
  return app.inject({
    method: 'POST',
    url: `/api/events/${eventId}/purchases`,
    ...(token ? authHeaders(token) : {}),
    payload: { cardNumber },
  });
}

async function ticketStatus(ticketId: string): Promise<string> {
  const { rows } = await pool.query<{ status: string }>(
    'SELECT status FROM tickets WHERE id = $1',
    [ticketId],
  );
  return rows[0]?.status ?? 'missing';
}

async function eventStatus(eventId: string): Promise<{ status: string; cancelled_at: Date | null }> {
  const { rows } = await pool.query<{ status: string; cancelled_at: Date | null }>(
    'SELECT status, cancelled_at FROM events WHERE id = $1',
    [eventId],
  );
  return rows[0];
}

/** R05: cancelled events have 0 available seats; otherwise capacity - (pending + confirmed). */
async function availableSeatsR05(eventId: string): Promise<number> {
  const { rows } = await pool.query<{
    status: string;
    capacity: number;
    occupied: number;
  }>(
    `SELECT e.status, e.capacity,
            COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed'))::int AS occupied
       FROM events e
       LEFT JOIN tickets t ON t.event_id = e.id
      WHERE e.id = $1
      GROUP BY e.id`,
    [eventId],
  );
  const row = rows[0];
  if (!row) throw new Error(`event ${eventId} missing`);
  return row.status === 'cancelled' ? 0 : row.capacity - row.occupied;
}

interface JobRow {
  id: string;
  processed_at: Date | null;
  resolution: string | null;
}

async function jobForTicket(ticketId: string): Promise<JobRow> {
  const { rows } = await pool.query<JobRow>(
    'SELECT id, processed_at, resolution FROM payment_jobs WHERE ticket_id = $1',
    [ticketId],
  );
  if (!rows[0]) throw new Error(`no payment job for ticket ${ticketId}`);
  return rows[0];
}

async function waitForJobProcessed(ticketId: string, timeoutMs = 5000): Promise<JobRow> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = await jobForTicket(ticketId);
    if (job.processed_at) return job;
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for job of ticket ${ticketId} to resolve`);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Simulates a gateway delivery that slipped past the cancellation close:
 * reopens the job and makes it immediately due without touching the ticket.
 */
async function reopenJobDue(ticketId: string): Promise<void> {
  await pool.query(
    `UPDATE payment_jobs
        SET processed_at = NULL, resolution = NULL, resolve_at = now() - interval '1 second'
      WHERE ticket_id = $1`,
    [ticketId],
  );
}

async function runWorkerUntilJobResolves(ticketId: string, timeoutMs = 5000): Promise<JobRow> {
  const stopWorker = startPaymentWorker(25);
  try {
    return await waitForJobProcessed(ticketId, timeoutMs);
  } finally {
    stopWorker();
  }
}

describe('CT-F05-01 cancel published leaves the vitrine and freezes edit/publish', () => {
  it('cancels a published event, removes it from the public listing and rejects PATCH/publish', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 10, priceCents: 10000 });
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');

    const res = await cancelAs(token, eventId);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ status: 'cancelled', refunded: 0, cancelled: 0 });

    const event = await eventStatus(eventId);
    expect(event.status).toBe('cancelled');
    expect(event.cancelled_at).not.toBeNull();

    // Leaves the public vitrine and the public detail endpoint.
    const list = await app.inject({ method: 'GET', url: '/api/events' });
    expect(list.statusCode).toBe(200);
    const ids = (list.json() as Array<{ id: string }>).map((e) => e.id);
    expect(ids).not.toContain(eventId);

    const detail = await app.inject({ method: 'GET', url: `/api/events/${eventId}` });
    expect(detail.statusCode).toBe(404);
    expect(detail.json()).toEqual({ error: 'event_not_available' });

    // F02 blocks edit and republication of a cancelled event.
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/organizer/events/${eventId}`,
      ...authHeaders(token),
      payload: { name: 'Tentativa de edição' },
    });
    expect(patch.statusCode).toBe(409);
    expect(patch.json()).toEqual({ error: 'conflict' });

    const publish = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${eventId}/publish`,
      ...authHeaders(token),
    });
    expect(publish.statusCode).toBe(409);
    expect(publish.json()).toEqual({ error: 'conflict' });

    // Purchase attempts are rejected as unavailable.
    const buyer = await loginAs('participante@catraca.dev', 'Part@123');
    const purchase = await purchaseAs(buyer, eventId, '4111111111110001');
    expect(purchase.statusCode).toBe(404);
    expect(purchase.json()).toEqual({ error: 'event_not_available' });

    // Name was not changed by the rejected PATCH.
    const { rows } = await pool.query<{ name: string }>('SELECT name FROM events WHERE id = $1', [
      eventId,
    ]);
    expect(rows[0].name).toBe(`Evento ${eventId}`);
  });
});

describe('CT-F05-02 ticket transitions and zero available seats', () => {
  it('confirmed become refunded, pending become cancelled, declined stays declined', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 10, priceCents: 20000 });

    const confirmed = await insertTicket(eventId, 'confirmed');
    const checkedIn = await insertTicket(eventId, 'confirmed', { checkedIn: true });
    const pending = await insertTicket(eventId, 'pending');
    const declined = await insertTicket(eventId, 'declined');

    expect(await availableSeatsR05(eventId)).toBe(7); // capacity 10 - (2 confirmed + 1 pending)

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await cancelAs(token, eventId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'cancelled', refunded: 2, cancelled: 1 });

    // Transition is synchronous in the same transaction (R11, << 10 s).
    expect(await ticketStatus(confirmed.id)).toBe('refunded');
    expect(await ticketStatus(checkedIn.id)).toBe('refunded');
    expect(await ticketStatus(pending.id)).toBe('cancelled');
    expect(await ticketStatus(declined.id)).toBe('declined');

    // R05: a cancelled event has 0 available seats.
    expect(await availableSeatsR05(eventId)).toBe(0);

    // Nothing left occupying seats and nothing sellable.
    const { rows: occupied } = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId],
    );
    expect(occupied[0].n).toBe(0);

    const detail = await app.inject({ method: 'GET', url: `/api/events/${eventId}` });
    expect(detail.statusCode).toBe(404);
    expect(detail.json()).toEqual({ error: 'event_not_available' });

    const buyer = await loginAs('participante@catraca.dev', 'Part@123');
    const purchase = await purchaseAs(buyer, eventId, '4111111111110001');
    expect(purchase.statusCode).toBe(404);
    expect(purchase.json()).toEqual({ error: 'event_not_available' });
  });
});

describe('CT-F05-03 late gateway cannot resurrect a cancelled ticket (R11 race)', () => {
  it('cancel before a slow job is due; ticket stays cancelled after the worker resolves the job', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });

    // Slow-card job (0003) due far in the future; cancellation happens before it is due.
    const { id: ticketId } = await insertPendingWithJob(eventId, 'approved', 60_000);
    const before = await jobForTicket(ticketId);
    expect(before.processed_at).toBeNull();

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await cancelAs(token, eventId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'cancelled', refunded: 0, cancelled: 1 });
    expect(await ticketStatus(ticketId)).toBe('cancelled');

    // Cancellation closed the open job.
    const closed = await jobForTicket(ticketId);
    expect(closed.processed_at).not.toBeNull();
    expect(closed.resolution).toBe('skipped_event_cancelled');

    // Force the gateway delivery window open and let the worker process the job.
    await reopenJobDue(ticketId);
    const job = await runWorkerUntilJobResolves(ticketId);
    expect(job.resolution).toBe('skipped_event_cancelled');

    // R11: the late resolution never flips the ticket back.
    expect(await ticketStatus(ticketId)).toBe('cancelled');
    expect(await eventStatus(eventId)).toMatchObject({ status: 'cancelled' });
  });

  it('slow window elapses after cancel and the ticket never becomes confirmed/declined', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });

    // 350 ms sits inside the configured slow window (300-400 ms in tests) — the
    // compressed stand-in for the production 30-40 s cartões 0003/0004 (XF-07).
    const { id: ticketId } = await insertPendingWithJob(eventId, 'approved', 350);

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await cancelAs(token, eventId);
    expect(res.statusCode).toBe(200);
    expect(await ticketStatus(ticketId)).toBe('cancelled');

    const stopWorker = startPaymentWorker(25);
    try {
      // Wait past the original resolve_at and several worker ticks.
      await sleep(700);
    } finally {
      stopWorker();
    }

    expect(await ticketStatus(ticketId)).toBe('cancelled');
    const job = await jobForTicket(ticketId);
    expect(job.processed_at).not.toBeNull();
    expect(job.resolution).toBe('skipped_event_cancelled');
  });

  it('job already due races cancellation; ticket ends cancelled or refunded, never confirmed/pending', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });

    // resolve_at already in the past: the worker may tick before, during or after cancel.
    const { id: ticketId } = await insertPendingWithJob(eventId, 'approved', -1_000);

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const stopWorker = startPaymentWorker(25);
    try {
      const [cancelRes] = await Promise.all([cancelAs(token, eventId), sleep(50)]);
      expect(cancelRes.statusCode).toBe(200);
    } finally {
      stopWorker();
    }

    // Whatever interleaving the event lock produced, the end state is coherent:
    // the event is cancelled and the ticket is either cancelled (cancel won) or
    // refunded (worker confirmed first and cancellation then refunded it).
    await waitForJobProcessed(ticketId);
    expect((await eventStatus(eventId)).status).toBe('cancelled');
    const status = await ticketStatus(ticketId);
    expect(['cancelled', 'refunded']).toContain(status);
    expect(status).not.toBe('pending');
    expect(status).not.toBe('confirmed');
  });

  it('worker late path marks skipped_event_cancelled and leaves the ticket untouched', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });
    const { id: ticketId } = await insertPendingWithJob(eventId, 'approved', 60_000);

    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await cancelAs(token, eventId);
    expect(res.statusCode).toBe(200);
    expect(await ticketStatus(ticketId)).toBe('cancelled');

    // A job that escapes the cancellation close (or arrives late) must take the
    // worker's `event.status <> 'published'` branch without touching the ticket.
    await reopenJobDue(ticketId);
    const job = await runWorkerUntilJobResolves(ticketId);
    expect(job.resolution).toBe('skipped_event_cancelled');
    expect(await ticketStatus(ticketId)).toBe('cancelled');
  });

  it('worker ticket update is conditional on status = pending', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });

    // Published event + already-cancelled ticket + open job: the worker must not
    // promote the ticket (guard: UPDATE tickets ... WHERE status = 'pending').
    const { id: ticketId } = await insertPendingWithJob(eventId, 'approved', -1_000);
    await pool.query(`UPDATE tickets SET status = 'cancelled' WHERE id = $1`, [ticketId]);

    const job = await runWorkerUntilJobResolves(ticketId);
    expect(job.resolution).toBe('skipped_not_pending');
    expect(await ticketStatus(ticketId)).toBe('cancelled');
  });
});

describe('CT-F05-04 only the owner cancels, and only once', () => {
  it('organizer B, participant and visitor cannot cancel organizer A event', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });

    const tokenB = await loginAs('orgb@catraca.dev', 'OrgB@123');
    const foreign = await cancelAs(tokenB, eventId);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual({ error: 'not_found' });

    const buyer = await loginAs('participante@catraca.dev', 'Part@123');
    const participant = await cancelAs(buyer, eventId);
    expect(participant.statusCode).toBe(403);
    expect(participant.json()).toEqual({ error: 'forbidden' });

    const visitor = await cancelAs(null, eventId);
    expect(visitor.statusCode).toBe(401);
    expect(visitor.json()).toEqual({ error: 'unauthorized' });

    // Nobody succeeded: the event is still published.
    expect((await eventStatus(eventId)).status).toBe('published');
  });

  it('cancelling a draft event is rejected and the draft stays untouched', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, {
      capacity: 5,
      priceCents: 10000,
      status: 'draft',
    });
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');

    const res = await cancelAs(token, eventId);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'conflict' });

    const event = await eventStatus(eventId);
    expect(event.status).toBe('draft');
    expect(event.cancelled_at).toBeNull();
  });

  it('cancelling an already cancelled event is rejected and state is unchanged', async () => {
    const organizerId = await seededOrganizerId();
    const eventId = await createPublishedEvent(organizerId, { capacity: 5, priceCents: 10000 });
    await insertTicket(eventId, 'confirmed');
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');

    const first = await cancelAs(token, eventId);
    expect(first.statusCode).toBe(200);
    const afterFirst = await eventStatus(eventId);

    const second = await cancelAs(token, eventId);
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({ error: 'conflict' });

    const afterSecond = await eventStatus(eventId);
    expect(afterSecond.status).toBe('cancelled');
    expect(afterSecond.cancelled_at).toEqual(afterFirst.cancelled_at);
  });

  it('missing event id returns 404 without leaking anything', async () => {
    const token = await loginAs('orga@catraca.dev', 'OrgA@123');
    const res = await cancelAs(token, 'evt_missing');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not_found' });
  });
});
