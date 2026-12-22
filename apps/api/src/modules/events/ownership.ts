import type pg from 'pg';
import { notFound } from '../../lib/errors.js';

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  location: string;
  capacity: number;
  price_cents: number;
  status: 'draft' | 'published' | 'cancelled';
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const EVENT_COLUMNS = `id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at`;

/**
 * Loads an event and asserts it belongs to `organizerId`.
 * Returns `404 not_found` when the event is missing or owned by someone else,
 * without leaking any field of the foreign event.
 */
export async function assertEventOwner(
  client: pg.Pool | pg.PoolClient,
  eventId: string,
  organizerId: string,
): Promise<EventRow> {
  const { rows } = await client.query<EventRow>(
    `SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1`,
    [eventId],
  );
  const row = rows[0];
  if (!row || row.organizer_id !== organizerId) throw notFound();
  return row;
}

export function toEventPayload(row: EventRow) {
  return {
    id: row.id,
    name: row.name,
    startsAt: row.starts_at.toISOString(),
    location: row.location,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
  };
}
