import type pg from 'pg';
import { withTransaction } from '../../db/pool.js';
import { conflict, invalidRequest, notFound } from '../../lib/errors.js';
import { generateTicketCode, newTicketId } from '../../lib/ids.js';
import { enqueuePaymentJob, resolveGatewayPlan } from '../gateway/worker.js';

export interface CreateTicketPurchaseInput {
  eventId: string;
  buyerEmail: string;
  cardNumber: string;
  channel: 'web' | 'partner';
  userId: string | null;
}

export interface CreateTicketPurchaseResult {
  ticketId: string;
  code: string;
  status: 'pending';
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CARD_SHAPE = /^\d{16}$/;

const UNIQUE_VIOLATION = '23505';
const CODE_INSERT_ATTEMPTS = 5;

async function insertTicketRow(
  client: pg.PoolClient,
  args: {
    eventId: string;
    buyerEmail: string;
    cardLast4: string;
    priceCents: number;
    channel: 'web' | 'partner';
    userId: string | null;
  },
): Promise<{ id: string; code: string }> {
  const id = newTicketId();
  const code = generateTicketCode();
  await client.query(
    `INSERT INTO tickets (id, code, event_id, user_id, buyer_email, channel, price_cents, status, card_last4)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)`,
    [id, code, args.eventId, args.userId, args.buyerEmail, args.channel, args.priceCents, args.cardLast4],
  );
  return { id, code };
}

/**
 * Creates one ticket for an event, occupying a seat immediately as `pending`
 * and scheduling the simulated gateway job. Never waits for the gateway (R06).
 *
 * Lock order inside the transaction: `events` (FOR UPDATE) -> `tickets` ->
 * `payment_jobs`. Isolation stays at the default READ COMMITTED.
 *
 * Throws:
 * - 422 invalid_request — bad email/card (before any row is written)
 * - 404 event_not_available — missing or not published
 * - 409 sold_out — occupied (pending + confirmed) >= capacity
 */
export async function createTicketPurchase(
  input: CreateTicketPurchaseInput,
): Promise<CreateTicketPurchaseResult> {
  const buyerEmail = input.buyerEmail.trim();
  const cardNumber = input.cardNumber.trim();

  // Card and email are validated BEFORE opening a transaction: invalid input
  // must never create a ticket row.
  if (!EMAIL_SHAPE.test(buyerEmail) || !CARD_SHAPE.test(cardNumber)) {
    throw invalidRequest();
  }
  const cardLast4 = cardNumber.slice(-4);

  return withTransaction(async (client) => {
    const { rows: eventRows } = await client.query<{
      id: string;
      status: string;
      capacity: number;
      price_cents: number;
    }>(
      `SELECT id, status, capacity, price_cents
         FROM events
        WHERE id = $1
        FOR UPDATE`,
      [input.eventId],
    );
    const event = eventRows[0];
    if (!event || event.status !== 'published') throw notFound('event_not_available');

    const { rows: occupiedRows } = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n
         FROM tickets
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [input.eventId],
    );
    const occupied = occupiedRows[0]?.n ?? 0;
    if (occupied >= event.capacity) throw conflict('sold_out');

    let ticketId = '';
    let code = '';
    let inserted = false;
    for (let attempt = 0; attempt < CODE_INSERT_ATTEMPTS && !inserted; attempt += 1) {
      // Savepoint keeps the transaction usable after a code unique violation.
      await client.query('SAVEPOINT ticket_code_retry');
      try {
        const row = await insertTicketRow(client, {
          eventId: input.eventId,
          buyerEmail,
          cardLast4,
          priceCents: event.price_cents,
          channel: input.channel,
          userId: input.userId,
        });
        await client.query('RELEASE SAVEPOINT ticket_code_retry');
        ticketId = row.id;
        code = row.code;
        inserted = true;
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT ticket_code_retry');
        if ((err as { code?: string }).code !== UNIQUE_VIOLATION) throw err;
      }
    }
    if (!inserted) throw conflict('conflict');

    const plan = resolveGatewayPlan(cardLast4);
    await enqueuePaymentJob(client, {
      eventId: input.eventId,
      ticketId,
      outcome: plan.outcome,
      delayMs: plan.delayMs,
    });

    return { ticketId, code, status: 'pending' };
  });
}
