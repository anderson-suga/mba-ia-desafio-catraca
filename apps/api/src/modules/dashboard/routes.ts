import type { FastifyInstance, FastifyRequest } from 'fastify';
import { pool } from '../../db/pool.js';
import { invalidRequest } from '../../lib/errors.js';
import { requireOrganizer } from '../auth/middleware.js';
import { getEventDashboard } from './service.js';

interface DashboardParams {
  id: string;
}

function readEventId(req: FastifyRequest): string {
  const { id } = req.params as DashboardParams;
  if (typeof id !== 'string' || id.length === 0) throw invalidRequest();
  return id;
}

export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.get('/api/organizer/events/:id/dashboard', { preHandler: requireOrganizer }, async (req) => {
    return getEventDashboard(pool, readEventId(req), req.user!.id);
  });
}
