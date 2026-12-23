import { withEventLock } from '../../db/pool.js';
import { conflict } from '../../lib/errors.js';
import { assertEventOwner } from '../events/ownership.js';

export interface CancelEventResult {
  status: 'cancelled';
  refunded: number;
  cancelled: number;
}

/**
 * Irreversible event cancellation (R11).
 *
 * Runs as a single synchronous transaction under `withEventLock`, keeping the
 * global lock order `events` -> `tickets` -> `payment_jobs`. Must finish in
 * milliseconds (well under the 10 s bound of R11).
 *
 * Steps (all inside the same transaction):
 *  1. Event must exist, be owned by `organizerId` and be `published`.
 *     `draft` or already-`cancelled` -> 409 conflict (irreversible; no second cancel).
 *  2. `events.status = 'cancelled'`, `cancelled_at = now()`.
 *  3. `confirmed` tickets -> `refunded`.
 *  4. `pending` tickets -> `cancelled` (declined stays `declined`).
 *  5. Open `payment_jobs` closed with `resolution = 'skipped_event_cancelled'`,
 *     so a late gateway response cannot mutate ticket state afterwards.
 */
export async function cancelEvent(
  eventId: string,
  organizerId: string,
): Promise<CancelEventResult> {
  return withEventLock(eventId, async (client) => {
    const current = await assertEventOwner(client, eventId, organizerId);

    // R11: only a published event can be cancelled. Draft never sold anything
    // and a cancelled event is frozen forever.
    if (current.status !== 'published') throw conflict('conflict');

    await client.query(
      `UPDATE events
          SET status = 'cancelled', cancelled_at = now(), updated_at = now()
        WHERE id = $1`,
      [eventId],
    );

    const { rowCount: refunded } = await client.query(
      `UPDATE tickets SET status = 'refunded', updated_at = now()
        WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );

    const { rowCount: cancelled } = await client.query(
      `UPDATE tickets SET status = 'cancelled', updated_at = now()
        WHERE event_id = $1 AND status = 'pending'`,
      [eventId],
    );

    // R11: close every job still open. The worker keeps its own guards
    // (`event.status <> 'published'`, `tickets ... WHERE status = 'pending'`)
    // for jobs that slip through this close.
    await client.query(
      `UPDATE payment_jobs
          SET processed_at = now(), resolution = 'skipped_event_cancelled'
        WHERE event_id = $1 AND processed_at IS NULL`,
      [eventId],
    );

    return {
      status: 'cancelled',
      refunded: refunded ?? 0,
      cancelled: cancelled ?? 0,
    };
  });
}
