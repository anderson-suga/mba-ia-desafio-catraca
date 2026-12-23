import type pg from 'pg';
import { CHECKIN_MESSAGES } from '@catraca/shared';
import { z } from 'zod';
import { withEventLock } from '../../db/pool.js';
import { invalidRequest } from '../../lib/errors.js';
import { assertEventOwner } from '../events/ownership.js';

export const checkInSchema = z.object({
  code: z.string().min(1).max(64),
});

export type CheckInInput = z.infer<typeof checkInSchema>;

export interface CheckInResult {
  message: string;
  ok: boolean;
}

interface TicketRow {
  id: string;
  event_id: string;
  status: string;
  checked_in: boolean;
}

export function parseCheckInBody(body: unknown): CheckInInput {
  const parsed = checkInSchema.safeParse(body);
  if (!parsed.success) throw invalidRequest();
  return parsed.data;
}

/**
 * R10 — door check-in. Evaluates rules in strict order 1→5 inside a
 * transaction that locks `events` first (`withEventLock`), so check-in
 * serializes against cancellation and against a concurrent double use
 * of the same code.
 */
export async function checkInTicket(
  eventId: string,
  organizerId: string,
  rawCode: string,
): Promise<CheckInResult> {
  return withEventLock(eventId, async (client: pg.PoolClient) => {
    const event = await assertEventOwner(client, eventId, organizerId);
    const code = rawCode.trim().toUpperCase();

    const { rows } = await client.query<TicketRow>(
      `SELECT id, event_id, status, checked_in
         FROM tickets
        WHERE code = $1`,
      [code],
    );
    const ticket = rows[0];

    // (1) missing ticket or ticket of another event
    if (!ticket || ticket.event_id !== eventId) {
      return { message: CHECKIN_MESSAGES.invalidTicket, ok: false };
    }

    // (2) cancelled event
    if (event.status === 'cancelled') {
      return { message: CHECKIN_MESSAGES.eventCancelled, ok: false };
    }

    // (3) ticket not confirmed
    if (ticket.status !== 'confirmed') {
      return { message: CHECKIN_MESSAGES.ticketNotConfirmed, ok: false };
    }

    // (4) already used
    if (ticket.checked_in === true) {
      return { message: CHECKIN_MESSAGES.alreadyCheckedIn, ok: false };
    }

    // (5) grant entry — `checked_in` is a separate flag; status stays `confirmed`
    await client.query(
      `UPDATE tickets
          SET checked_in = true,
              checked_in_at = now(),
              updated_at = now()
        WHERE id = $1
          AND status = 'confirmed'
          AND checked_in = false`,
      [ticket.id],
    );
    return { message: CHECKIN_MESSAGES.entryAllowed, ok: true };
  });
}
