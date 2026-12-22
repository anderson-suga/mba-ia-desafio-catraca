import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { invalidRequest, notFound } from '../../lib/errors.js';
import { requireAuth, requireParticipant } from '../auth/middleware.js';
import { createTicketPurchase } from '../tickets/purchase.service.js';

interface EventParams {
  id: string;
}

function readEventId(req: FastifyRequest): string {
  const { id } = req.params as EventParams;
  if (typeof id !== 'string' || id.length === 0) throw invalidRequest();
  return id;
}

const purchaseSchema = z.object({
  buyerEmail: z.string().trim().email().max(320).optional(),
  cardNumber: z.string().trim().regex(/^\d{16}$/),
});

interface PublicEventRow {
  id: string;
  name: string;
  starts_at: Date;
  location: string;
  price_cents: number;
  capacity: number;
  available_seats: number;
  status?: string;
}

function toPublicEvent(row: PublicEventRow) {
  return {
    id: row.id,
    name: row.name,
    startsAt: row.starts_at.toISOString(),
    location: row.location,
    priceCents: row.price_cents,
    capacity: row.capacity,
    availableSeats: row.available_seats,
    ...(row.status !== undefined ? { status: row.status } : {}),
  };
}

export async function storefrontRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // Public vitrine: only published events (R02).
  app.get('/api/events', async () => {
    const { rows } = await pool.query<PublicEventRow>(
      `SELECT e.id, e.name, e.starts_at, e.location, e.price_cents, e.capacity,
              (e.capacity - COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')))::int
                AS available_seats
         FROM events e
         LEFT JOIN tickets t ON t.event_id = e.id
        WHERE e.status = 'published'
        GROUP BY e.id
        ORDER BY e.starts_at ASC, e.id ASC`,
    );
    return rows.map(toPublicEvent);
  });

  app.get('/api/events/:id', async (req) => {
    const { rows } = await pool.query<PublicEventRow>(
      `SELECT e.id, e.name, e.starts_at, e.location, e.price_cents, e.capacity, e.status,
              (e.capacity - COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')))::int
                AS available_seats
         FROM events e
         LEFT JOIN tickets t ON t.event_id = e.id
        WHERE e.id = $1 AND e.status = 'published'
        GROUP BY e.id`,
      [readEventId(req)],
    );
    const row = rows[0];
    if (!row) throw notFound('event_not_available');
    return toPublicEvent(row);
  });

  // Web purchase: participant only (R06 — 1 ticket, pending, no gateway wait).
  app.post('/api/events/:id/purchases', { preHandler: requireParticipant }, async (req, reply) => {
    const parsed = purchaseSchema.safeParse(req.body);
    if (!parsed.success) throw invalidRequest();
    const buyerEmail = parsed.data.buyerEmail ?? req.user!.email;
    const result = await createTicketPurchase({
      eventId: readEventId(req),
      buyerEmail,
      cardNumber: parsed.data.cardNumber,
      channel: 'web',
      userId: req.user!.id,
    });
    reply.code(202);
    return result;
  });

  app.get('/api/my-tickets', { preHandler: requireAuth }, async (req) => {
    const { rows } = await pool.query<{
      id: string;
      code: string;
      event_id: string;
      event_name: string;
      status: string;
      price_cents: number;
      checked_in: boolean;
    }>(
      `SELECT t.id, t.code, t.event_id, e.name AS event_name, t.status, t.price_cents, t.checked_in
         FROM tickets t
         JOIN events e ON e.id = t.event_id
        WHERE t.user_id = $1
        ORDER BY t.created_at DESC, t.id DESC`,
      [req.user!.id],
    );
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      eventId: row.event_id,
      eventName: row.event_name,
      status: row.status,
      priceCents: row.price_cents,
      checkedIn: row.checked_in,
    }));
  });
}
