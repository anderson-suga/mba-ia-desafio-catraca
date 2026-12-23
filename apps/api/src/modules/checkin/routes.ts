import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireOrganizer } from '../auth/middleware.js';
import { invalidRequest } from '../../lib/errors.js';
import { checkInTicket, parseCheckInBody } from './service.js';

interface CheckInParams {
  id: string;
}

function readEventId(req: FastifyRequest): string {
  const { id } = req.params as CheckInParams;
  if (typeof id !== 'string' || id.length === 0) throw invalidRequest();
  return id;
}

export async function checkinRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.post(
    '/api/organizer/events/:id/check-in',
    { preHandler: requireOrganizer },
    async (req) => {
      const input = parseCheckInBody(req.body);
      return checkInTicket(readEventId(req), req.user!.id, input.code);
    },
  );
}
