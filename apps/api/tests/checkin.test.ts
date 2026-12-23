import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectResponse } from 'light-my-request';
import { CHECKIN_MESSAGES } from '@catraca/shared';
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

async function organizerIdOf(email: string): Promise<string> {
  const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  expect(rows[0]).toBeTruthy();
  return rows[0].id as string;
}

function checkInUrl(eventId: string) {
  return `/api/organizer/events/${eventId}/check-in`;
}

async function checkIn(token: string, eventId: string, code: unknown) {
  return app.inject({
    method: 'POST',
    url: checkInUrl(eventId),
    ...authHeaders(token),
    payload: { code },
  });
}

/** Event owned by the seeded organizer `orga@catraca.dev`. */
async function ownedEvent(
  overrides: { status?: 'draft' | 'published' | 'cancelled' } = {},
): Promise<string> {
  return createPublishedEvent(await organizerIdOf('orga@catraca.dev'), overrides);
}

async function ownerToken(): Promise<string> {
  return loginAs('orga@catraca.dev', 'OrgA@123');
}

describe('CT-F04-01 confirmed code grants entry; repeat is already used', () => {
  it('first check-in returns Entrada liberada and the same code returns Ingresso já utilizado', async () => {
    const eventId = await ownedEvent();
    const ticket = await insertTicket(eventId, 'confirmed');
    const token = await ownerToken();

    const first = await checkIn(token, eventId, ticket.code);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ message: CHECKIN_MESSAGES.entryAllowed, ok: true });

    const second = await checkIn(token, eventId, ticket.code);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual({ message: CHECKIN_MESSAGES.alreadyCheckedIn, ok: false });
  });

  it('normalizes code with trim + uppercase before lookup', async () => {
    const eventId = await ownedEvent();
    const ticket = await insertTicket(eventId, 'confirmed');
    const token = await ownerToken();

    const res = await checkIn(token, eventId, `  ${ticket.code.toLowerCase()}  `);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: CHECKIN_MESSAGES.entryAllowed, ok: true });
  });
});

describe('CT-F04-02 non-confirmed tickets are rejected', () => {
  it.each(['pending', 'declined', 'cancelled', 'refunded'] as const)(
    'status %s returns Ingresso não confirmado',
    async (status) => {
      const eventId = await ownedEvent();
      const ticket = await insertTicket(eventId, status);
      const token = await ownerToken();

      const res = await checkIn(token, eventId, ticket.code);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ message: CHECKIN_MESSAGES.ticketNotConfirmed, ok: false });

      const { rows } = await pool.query('SELECT checked_in FROM tickets WHERE id = $1', [ticket.id]);
      expect(rows[0].checked_in).toBe(false);
    },
  );
});

describe('CT-F04-03 unknown code or code from another event is invalid', () => {
  it('nonexistent code ZZZZZZZZ returns Ingresso inválido para este evento', async () => {
    const eventId = await ownedEvent();
    const token = await ownerToken();

    const res = await checkIn(token, eventId, 'ZZZZZZZZ');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: CHECKIN_MESSAGES.invalidTicket, ok: false });
  });

  it('valid confirmed code of another event returns Ingresso inválido para este evento', async () => {
    const eventId = await ownedEvent();
    const otherEventId = await ownedEvent();
    const foreign = await insertTicket(otherEventId, 'confirmed');
    const token = await ownerToken();

    const res = await checkIn(token, eventId, foreign.code);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: CHECKIN_MESSAGES.invalidTicket, ok: false });

    const { rows } = await pool.query('SELECT checked_in FROM tickets WHERE id = $1', [foreign.id]);
    expect(rows[0].checked_in).toBe(false);
  });
});

describe('CT-F04-04 cancelled event reports Evento cancelado after the invalid-code rule', () => {
  it('valid code of a cancelled event returns Evento cancelado', async () => {
    const eventId = await ownedEvent({ status: 'cancelled' });
    const ticket = await insertTicket(eventId, 'confirmed');
    const token = await ownerToken();

    const res = await checkIn(token, eventId, ticket.code);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: CHECKIN_MESSAGES.eventCancelled, ok: false });

    const { rows } = await pool.query('SELECT checked_in FROM tickets WHERE id = $1', [ticket.id]);
    expect(rows[0].checked_in).toBe(false);
  });

  it('nonexistent and other-event codes stay ahead of the cancelled-event rule', async () => {
    const eventId = await ownedEvent({ status: 'cancelled' });
    const otherEventId = await ownedEvent();
    const foreign = await insertTicket(otherEventId, 'confirmed');
    const token = await ownerToken();

    const unknown = await checkIn(token, eventId, 'ZZZZZZZZ');
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json()).toEqual({ message: CHECKIN_MESSAGES.invalidTicket, ok: false });

    const other = await checkIn(token, eventId, foreign.code);
    expect(other.statusCode).toBe(200);
    expect(other.json()).toEqual({ message: CHECKIN_MESSAGES.invalidTicket, ok: false });
  });
});

describe('CT-F04-05 check-in keeps status confirmed and sets checked_in', () => {
  it('after Entrada liberada the ticket is still confirmed with checked_in = true', async () => {
    const eventId = await ownedEvent();
    const ticket = await insertTicket(eventId, 'confirmed');
    const token = await ownerToken();

    const res = await checkIn(token, eventId, ticket.code);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: CHECKIN_MESSAGES.entryAllowed, ok: true });

    const { rows } = await pool.query(
      'SELECT status, checked_in, checked_in_at FROM tickets WHERE id = $1',
      [ticket.id],
    );
    expect(rows[0].status).toBe('confirmed');
    expect(rows[0].checked_in).toBe(true);
    expect(rows[0].checked_in_at).not.toBeNull();
  });
});

describe('CT-F04-06 only the owner organizer can check in', () => {
  it("organizer B gets 404, participant 403 and visitor 401 on A's event", async () => {
    const eventId = await ownedEvent();
    const ticket = await insertTicket(eventId, 'confirmed');
    const tokenB = await loginAs('orgb@catraca.dev', 'OrgB@123');
    const tokenP = await loginAs('participante@catraca.dev', 'Part@123');

    const asB = await checkIn(tokenB, eventId, ticket.code);
    expect(asB.statusCode).toBe(404);
    expect(asB.json()).toEqual({ error: 'not_found' });

    const asP = await checkIn(tokenP, eventId, ticket.code);
    expect(asP.statusCode).toBe(403);
    expect(asP.json()).toEqual({ error: 'forbidden' });

    const asVisitor = await app.inject({
      method: 'POST',
      url: checkInUrl(eventId),
      payload: { code: ticket.code },
    });
    expect(asVisitor.statusCode).toBe(401);
    expect(asVisitor.json()).toEqual({ error: 'unauthorized' });

    const { rows } = await pool.query('SELECT checked_in FROM tickets WHERE id = $1', [ticket.id]);
    expect(rows[0].checked_in).toBe(false);
  });
});

describe('concurrent double check-in', () => {
  it('two parallel requests on the same code yield exactly one Entrada liberada', async () => {
    const eventId = await ownedEvent();
    const ticket = await insertTicket(eventId, 'confirmed');
    const token = await ownerToken();

    const [r1, r2] = await Promise.all([
      checkIn(token, eventId, ticket.code),
      checkIn(token, eventId, ticket.code),
    ]);

    const bodies = [r1.json() as { message: string }, r2.json() as { message: string }];
    const allowed = bodies.filter((b) => b.message === CHECKIN_MESSAGES.entryAllowed);
    const reused = bodies.filter((b) => b.message === CHECKIN_MESSAGES.alreadyCheckedIn);
    expect(allowed).toHaveLength(1);
    expect(reused).toHaveLength(1);

    const { rows } = await pool.query('SELECT status, checked_in FROM tickets WHERE id = $1', [
      ticket.id,
    ]);
    expect(rows[0].status).toBe('confirmed');
    expect(rows[0].checked_in).toBe(true);
  });
});

describe('request contract', () => {
  it('missing or non-string code is rejected with 422 invalid_request', async () => {
    const eventId = await ownedEvent();
    const token = await ownerToken();

    for (const payload of [{}, { code: 123 }, { code: '' }, { code: null }]) {
      const res = await app.inject({
        method: 'POST',
        url: checkInUrl(eventId),
        ...authHeaders(token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(422);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
  });

  it('responses send Cache-Control: no-store', async () => {
    const eventId = await ownedEvent();
    const ticket = await insertTicket(eventId, 'confirmed');
    const token = await ownerToken();

    const res = await checkIn(token, eventId, ticket.code);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
