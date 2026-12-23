import type { FastifyInstance, FastifyRequest } from 'fastify';
import { pool } from '../../db/pool.js';
import { invalidRequest, notFound } from '../../lib/errors.js';
import {
  createTicketPurchase,
  type CreateTicketPurchaseResult,
} from '../tickets/purchase.service.js';
import { requirePartnerApiKey } from './middleware.js';
import { purchaseBodySchema } from './schemas.js';

interface PartnerEventDto {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

interface PartnerTicketDto {
  ticketId: string;
  code: string;
  eventId: string;
  status: string;
  checkedIn: boolean;
}

interface EventParams {
  eventId: string;
}

interface TicketParams {
  ticketId: string;
}

function readEventId(req: FastifyRequest): string {
  const { eventId } = req.params as EventParams;
  if (typeof eventId !== 'string' || eventId.length === 0) throw invalidRequest();
  return eventId;
}

function readTicketId(req: FastifyRequest): string {
  const { ticketId } = req.params as TicketParams;
  if (typeof ticketId !== 'string' || ticketId.length === 0) throw invalidRequest();
  return ticketId;
}

/**
 * Fixed partner API (contract immutable):
 * 1. GET  /api/partner/events
 * 2. POST /api/partner/events/:eventId/purchases
 * 3. GET  /api/partner/tickets/:ticketId
 *
 * Every route requires `X-Api-Key`. Body validation uses Zod `safeParse` inside
 * the handler so Fastify/AJV never answers 400 (invalid JSON stays 422 via the
 * app-level SyntaxError handler).
 */
export async function partnerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // Malformed JSON must answer 422 invalid_request, never Fastify's 400.
  // Scoped to this plugin so the shared app-level handler stays untouched.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_req, body, done) => {
      const text = typeof body === 'string' ? body.trim() : '';
      if (text.length === 0) {
        done(null, undefined);
        return;
      }
      try {
        done(null, JSON.parse(text));
      } catch {
        done(invalidRequest(), undefined);
      }
    },
  );

  // Published events only (R02), with R05 seat availability.
  app.get('/api/partner/events', { preHandler: requirePartnerApiKey }, async () => {
    const { rows } = await pool.query<{
      id: string;
      name: string;
      starts_at: Date;
      price_cents: number;
      available_seats: number;
    }>(
      `SELECT e.id, e.name, e.starts_at, e.price_cents,
              (e.capacity - COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')))::int
                AS available_seats
         FROM events e
         LEFT JOIN tickets t ON t.event_id = e.id
        WHERE e.status = 'published'
        GROUP BY e.id
        ORDER BY e.starts_at ASC, e.id ASC`,
    );
    return rows.map((row): PartnerEventDto => ({
      id: row.id,
      name: row.name,
      startsAt: row.starts_at.toISOString(),
      priceCents: row.price_cents,
      availableSeats: row.available_seats,
    }));
  });

  // Strict error order: 401 (hook) -> 422 invalid_request -> 404
  // event_not_available -> 409 sold_out -> 202 pending.
  app.post(
    '/api/partner/events/:eventId/purchases',
    { preHandler: requirePartnerApiKey },
    async (req, reply): Promise<CreateTicketPurchaseResult> => {
      // Body first: 422 must beat 404/409 even for unknown or sold-out events.
      const parsed = purchaseBodySchema.safeParse(req.body);
      if (!parsed.success) throw invalidRequest();

      const result = await createTicketPurchase({
        eventId: readEventId(req),
        buyerEmail: parsed.data.buyerEmail,
        cardNumber: parsed.data.cardNumber,
        channel: 'partner',
        userId: null,
      });
      reply.code(202);
      return result;
    },
  );

  // Cross-channel lookup (web or partner) — never filter by channel.
  app.get(
    '/api/partner/tickets/:ticketId',
    { preHandler: requirePartnerApiKey },
    async (req): Promise<PartnerTicketDto> => {
      const { rows } = await pool.query<{
        id: string;
        code: string;
        event_id: string;
        status: string;
        checked_in: boolean;
      }>(
        `SELECT id, code, event_id, status, checked_in
           FROM tickets
          WHERE id = $1`,
        [readTicketId(req)],
      );
      const row = rows[0];
      if (!row) throw notFound('ticket_not_found');
      return {
        ticketId: row.id,
        code: row.code,
        eventId: row.event_id,
        status: row.status,
        checkedIn: row.checked_in,
      };
    },
  );
}
