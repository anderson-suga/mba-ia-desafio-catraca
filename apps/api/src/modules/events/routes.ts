import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireOrganizer } from '../auth/middleware.js';
import { invalidRequest } from '../../lib/errors.js';
import {
  createEvent,
  getOrganizerEvent,
  listOrganizerEvents,
  parseCreateEvent,
  parsePatchEvent,
  publishEvent,
  updateEvent,
} from './service.js';

interface EventParams {
  id: string;
}

function readEventId(req: FastifyRequest): string {
  const { id } = req.params as EventParams;
  if (typeof id !== 'string' || id.length === 0) throw invalidRequest();
  return id;
}

export async function eventsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.get('/api/organizer/events', { preHandler: requireOrganizer }, async (req) => {
    return listOrganizerEvents(req.user!.id);
  });

  app.post('/api/organizer/events', { preHandler: requireOrganizer }, async (req, reply) => {
    const input = parseCreateEvent(req.body);
    const event = await createEvent(req.user!.id, input);
    reply.code(201);
    return event;
  });

  app.get('/api/organizer/events/:id', { preHandler: requireOrganizer }, async (req) => {
    return getOrganizerEvent(readEventId(req), req.user!.id);
  });

  app.patch('/api/organizer/events/:id', { preHandler: requireOrganizer }, async (req) => {
    const input = parsePatchEvent(req.body);
    return updateEvent(readEventId(req), req.user!.id, input);
  });

  app.post('/api/organizer/events/:id/publish', { preHandler: requireOrganizer }, async (req) => {
    return publishEvent(readEventId(req), req.user!.id);
  });
}
