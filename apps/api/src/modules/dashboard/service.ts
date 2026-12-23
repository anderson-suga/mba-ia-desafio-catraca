import type { DashboardDto } from '@catraca/shared';
import type { DbClient } from '../../db/pool.js';
import { assertEventOwner } from '../events/ownership.js';

interface DashboardRow {
  confirmed: number;
  pending: number;
  check_ins: number;
  revenue_cents: number;
  refunded: number;
  capacity: number;
  status: 'draft' | 'published' | 'cancelled';
}

/**
 * R12 metrics for the event dashboard, computed in a single aggregate query.
 *
 * - `confirmed` counts every `confirmed` ticket, including those already checked in.
 * - `checkIns` counts `confirmed AND checked_in = true`.
 * - `revenueCents` sums the historical snapshot `tickets.price_cents` of `confirmed` tickets (R03).
 * - `availableSeats` is `0` for cancelled events, else `capacity - (confirmed + pending)` (R05).
 */
export async function getEventDashboard(
  client: DbClient,
  eventId: string,
  organizerId: string,
): Promise<DashboardDto> {
  const event = await assertEventOwner(client, eventId, organizerId);

  const { rows } = await client.query<DashboardRow>(
    `SELECT
       COUNT(*) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
       COUNT(*) FILTER (WHERE t.status = 'pending')::int AS pending,
       COUNT(*) FILTER (WHERE t.status = 'confirmed' AND t.checked_in = true)::int AS check_ins,
       COALESCE(SUM(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::int AS revenue_cents,
       COUNT(*) FILTER (WHERE t.status = 'refunded')::int AS refunded,
       e.capacity::int AS capacity,
       e.status AS status
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.id = $1
     GROUP BY e.id, e.capacity, e.status`,
    [eventId],
  );

  const row = rows[0];
  if (!row) {
    // assertEventOwner already guarantees the event exists and is owned.
    return {
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenueCents: 0,
      refunded: 0,
    };
  }

  const availableSeats =
    event.status === 'cancelled' ? 0 : row.capacity - (row.confirmed + row.pending);

  return {
    confirmed: row.confirmed,
    pending: row.pending,
    checkIns: row.check_ins,
    availableSeats,
    revenueCents: row.revenue_cents,
    refunded: row.refunded,
  };
}
