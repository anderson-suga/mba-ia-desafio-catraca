import type pg from 'pg';
import { pool } from '../../db/pool.js';
import { config } from '../../config.js';
import { newJobId } from '../../lib/ids.js';

export type GatewayOutcome = 'approved' | 'declined';

export interface GatewayPlan {
  outcome: GatewayOutcome;
  delayMs: number;
}

/** Simulated gateway rules keyed by the last 4 digits of the card. */
export function resolveGatewayPlan(cardLast4: string): GatewayPlan {
  const fast = () =>
    config.GATEWAY_FAST_MIN_MS +
    Math.floor(Math.random() * (config.GATEWAY_FAST_MAX_MS - config.GATEWAY_FAST_MIN_MS + 1));
  const slow = () =>
    config.GATEWAY_SLOW_MIN_MS +
    Math.floor(Math.random() * (config.GATEWAY_SLOW_MAX_MS - config.GATEWAY_SLOW_MIN_MS + 1));

  switch (cardLast4) {
    case '0001':
      return { outcome: 'approved', delayMs: fast() };
    case '0002':
      return { outcome: 'declined', delayMs: fast() };
    case '0003':
      return { outcome: 'approved', delayMs: slow() };
    case '0004':
      return { outcome: 'declined', delayMs: slow() };
    default:
      return { outcome: 'declined', delayMs: fast() };
  }
}

export async function enqueuePaymentJob(
  client: pg.PoolClient,
  args: { eventId: string; ticketId: string; outcome: GatewayOutcome; delayMs: number },
): Promise<string> {
  const id = newJobId();
  await client.query(
    `INSERT INTO payment_jobs (id, event_id, ticket_id, outcome, resolve_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [id, args.eventId, args.ticketId, args.outcome, args.delayMs / 1000],
  );
  return id;
}

async function processDueJobs(): Promise<void> {
  const { rows: jobs } = await pool.query<{
    id: string;
    event_id: string;
    ticket_id: string;
    outcome: GatewayOutcome;
  }>(
    `SELECT id, event_id, ticket_id, outcome
       FROM payment_jobs
      WHERE processed_at IS NULL AND resolve_at <= now()
      ORDER BY resolve_at
      LIMIT 20`,
  );
  for (const job of jobs) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Global lock order: events -> tickets -> payment_jobs
      const { rows: eventRows } = await client.query<{ status: string }>(
        'SELECT status FROM events WHERE id = $1 FOR UPDATE',
        [job.event_id],
      );
      // Plain read (no row lock): `events` FOR UPDATE already serializes per event.
      const { rows: jobRows } = await client.query<{ processed_at: string | null }>(
        'SELECT processed_at FROM payment_jobs WHERE id = $1',
        [job.id],
      );
      if (jobRows.length === 0 || jobRows[0].processed_at !== null) {
        await client.query('COMMIT');
        continue;
      }
      const eventStatus = eventRows[0]?.status;
      if (eventStatus !== 'published') {
        await client.query(
          `UPDATE payment_jobs
              SET processed_at = now(), resolution = 'skipped_event_cancelled'
            WHERE id = $1 AND processed_at IS NULL`,
          [job.id],
        );
        await client.query('COMMIT');
        continue;
      }
      // R08: gateway approved -> ticket `confirmed`; declined -> `declined`.
      const nextStatus = job.outcome === 'approved' ? 'confirmed' : 'declined';
      const { rowCount } = await client.query(
        `UPDATE tickets SET status = $1, updated_at = now()
          WHERE id = $2 AND status = 'pending'
          RETURNING id`,
        [nextStatus, job.ticket_id],
      );
      const { rowCount: jobUpdated } = await client.query(
        `UPDATE payment_jobs
            SET processed_at = now(), resolution = $2
          WHERE id = $1 AND processed_at IS NULL`,
        [job.id, rowCount ? job.outcome : 'skipped_not_pending'],
      );
      if (!jobUpdated) {
        await client.query('ROLLBACK');
        continue;
      }
      await client.query('COMMIT');
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore
      }
      // eslint-disable-next-line no-console
      console.error('payment worker job error', err);
    } finally {
      client.release();
    }
  }
}

export function startPaymentWorker(pollMs = 250): () => void {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    void processDueJobs()
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error('payment worker tick error', err);
      })
      .finally(() => {
        if (!stopped) {
          timer = setTimeout(tick, pollMs);
        }
      });
  };
  let timer: NodeJS.Timeout = setTimeout(tick, pollMs);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
