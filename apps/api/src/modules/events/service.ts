import type pg from 'pg';
import { pool, withEventLock } from '../../db/pool.js';
import { conflict, invalidRequest } from '../../lib/errors.js';
import { newEventId } from '../../lib/ids.js';
import { assertEventOwner, toEventPayload, type EventRow } from './ownership.js';
import {
  createEventSchema,
  isFutureDate,
  patchEventSchema,
  type CreateEventInput,
  type PatchEventInput,
} from './validation.js';

export type EventPayload = ReturnType<typeof toEventPayload>;

export async function listOrganizerEvents(organizerId: string): Promise<EventPayload[]> {
  const { rows } = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status,
            cancelled_at, created_at, updated_at
       FROM events
      WHERE organizer_id = $1
      ORDER BY created_at DESC, id DESC`,
    [organizerId],
  );
  return rows.map(toEventPayload);
}

export function parseCreateEvent(body: unknown): CreateEventInput {
  const parsed = createEventSchema.safeParse(body);
  if (!parsed.success) throw invalidRequest();
  if (!isFutureDate(parsed.data.startsAt)) throw invalidRequest();
  return parsed.data;
}

export function parsePatchEvent(body: unknown): PatchEventInput {
  const parsed = patchEventSchema.safeParse(body);
  if (!parsed.success) throw invalidRequest();
  return parsed.data;
}

export async function createEvent(
  organizerId: string,
  input: CreateEventInput,
): Promise<EventPayload> {
  const id = newEventId();
  const { rows } = await pool.query<EventRow>(
    `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status,
               cancelled_at, created_at, updated_at`,
    [
      id,
      organizerId,
      input.name,
      new Date(input.startsAt).toISOString(),
      input.location,
      input.capacity,
      input.priceCents,
    ],
  );
  return toEventPayload(rows[0]);
}

export async function getOrganizerEvent(
  eventId: string,
  organizerId: string,
): Promise<EventPayload> {
  const row = await assertEventOwner(pool, eventId, organizerId);
  return toEventPayload(row);
}

export async function updateEvent(
  eventId: string,
  organizerId: string,
  input: PatchEventInput,
): Promise<EventPayload> {
  return withEventLock(eventId, async (client: pg.PoolClient) => {
    const current = await assertEventOwner(client, eventId, organizerId);

    // R11: cancelled events are frozen.
    if (current.status === 'cancelled') throw conflict('conflict');

    // R01: a changed startsAt must still be in the future.
    if (input.startsAt !== undefined) {
      const nextMs = Date.parse(input.startsAt);
      if (nextMs !== current.starts_at.getTime() && !isFutureDate(input.startsAt)) {
        throw invalidRequest();
      }
    }

    // R03: capacity can never drop below occupied seats (pending + confirmed).
    if (input.capacity !== undefined && input.capacity < current.capacity) {
      const { rows } = await client.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM tickets
          WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
        [eventId],
      );
      if (input.capacity < rows[0].n) throw conflict('conflict');
    }

    const nextName = input.name ?? current.name;
    const nextStartsAt = input.startsAt ?? current.starts_at;
    const nextLocation = input.location ?? current.location;
    const nextCapacity = input.capacity ?? current.capacity;
    const nextPriceCents = input.priceCents ?? current.price_cents;

    // Price changes only affect future purchases: tickets keep their snapshot.
    const { rows } = await client.query<EventRow>(
      `UPDATE events
          SET name = $2,
              starts_at = $3,
              location = $4,
              capacity = $5,
              price_cents = $6,
              updated_at = now()
        WHERE id = $1
        RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status,
                  cancelled_at, created_at, updated_at`,
      [
        eventId,
        nextName,
        nextStartsAt instanceof Date ? nextStartsAt.toISOString() : new Date(nextStartsAt).toISOString(),
        nextLocation,
        nextCapacity,
        nextPriceCents,
      ],
    );
    return toEventPayload(rows[0]);
  });
}

export async function publishEvent(
  eventId: string,
  organizerId: string,
): Promise<EventPayload> {
  return withEventLock(eventId, async (client: pg.PoolClient) => {
    const current = await assertEventOwner(client, eventId, organizerId);

    // R02: only draft → published.
    if (current.status !== 'draft') throw conflict('conflict');

    const { rows } = await client.query<EventRow>(
      `UPDATE events
          SET status = 'published', updated_at = now()
        WHERE id = $1
        RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status,
                  cancelled_at, created_at, updated_at`,
      [eventId],
    );
    return toEventPayload(rows[0]);
  });
}
