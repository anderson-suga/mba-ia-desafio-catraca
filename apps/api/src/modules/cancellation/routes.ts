import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireOrganizer } from '../auth/middleware.js';
import { invalidRequest } from '../../lib/errors.js';
import { cancelEvent } from './service.js';

interface EventParams {
  id: string;
}

function readEventId(req: FastifyRequest): string {
  const { id } = req.params as EventParams;
  if (typeof id !== 'string' || id.length === 0) throw invalidRequest();
  return id;
}

export async function cancellationRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // R11: irreversible cancellation of a published event by its owner.
  app.post('/api/organizer/events/:id/cancel', { preHandler: requireOrganizer }, async (req) => {
    return cancelEvent(readEventId(req), req.user!.id);
  });
}
