import { afterAll, beforeAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedUsers } from '../src/scripts/seed.js';
import { newEventId, newUserId, generateTicketCode, newTicketId, newJobId } from '../src/lib/ids.js';
import { enqueuePaymentJob, resolveGatewayPlan } from '../src/modules/gateway/worker.js';
import { withTransaction } from '../src/db/pool.js';

export async function resetDatabase(): Promise<void> {
  await pool.query(
    'TRUNCATE payment_jobs, tickets, events, sessions, users RESTART IDENTITY CASCADE',
  );
  await seedUsers(pool);
}

export async function createOrganizer(email = `org-${Date.now()}@test.dev`): Promise<string> {
  const id = newUserId();
  await pool.query(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES ($1, $2, $3, $4, 'organizer')`,
    [id, 'Org Test', email, 'scrypt:aa:bb', ],
  );
  return id;
}

export async function createPublishedEvent(
  organizerId: string,
  overrides: { capacity?: number; priceCents?: number; status?: 'draft' | 'published' | 'cancelled' } = {},
): Promise<string> {
  const id = newEventId();
  await pool.query(
    `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
     VALUES ($1, $2, $3, now() + interval '30 days', 'Local Test', $4, $5, $6)`,
    [
      id,
      organizerId,
      `Evento ${id}`,
      overrides.capacity ?? 5,
      overrides.priceCents ?? 10000,
      overrides.status ?? 'published',
    ],
  );
  return id;
}

export async function insertTicket(
  eventId: string,
  status: string,
  opts: { priceCents?: number; checkedIn?: boolean } = {},
): Promise<{ id: string; code: string }> {
  const id = newTicketId();
  const code = generateTicketCode();
  await pool.query(
    `INSERT INTO tickets (id, code, event_id, buyer_email, channel, price_cents, status, checked_in, card_last4)
     VALUES ($1, $2, $3, 'buyer@test.dev', 'web', $4, $5, $6, '0001')`,
    [id, code, eventId, opts.priceCents ?? 10000, status, opts.checkedIn ?? false],
  );
  return { id, code };
}

export async function insertPendingWithJob(
  eventId: string,
  outcome: 'approved' | 'declined',
  delayMs: number,
): Promise<{ id: string; code: string }> {
  return withTransaction(async (client) => {
    const id = newTicketId();
    const code = generateTicketCode();
    await client.query(
      `INSERT INTO tickets (id, code, event_id, buyer_email, channel, price_cents, status, card_last4)
       VALUES ($1, $2, $3, 'buyer@test.dev', 'web', 10000, 'pending', '0003')`,
      [id, code, eventId],
    );
    await enqueuePaymentJob(client, { eventId, ticketId: id, outcome, delayMs });
    return { id, code };
  });
}

export function makeApp(): Promise<FastifyInstance> {
  return buildApp();
}

export async function setupTestApp(): Promise<FastifyInstance> {
  await runMigrations(pool);
  await resetDatabase();
  return buildApp();
}

export async function closeTestApp(app: FastifyInstance): Promise<void> {
  await app.close();
}

export { pool, beforeAll, afterAll, resolveGatewayPlan, newJobId };
