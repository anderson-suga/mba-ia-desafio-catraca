import type { FastifyInstance } from 'fastify';
import { requireOrganizer } from '../auth/middleware.js';

/**
 * F02 shell: keeps `requireOrganizer` mounted on a real /api/organizer/* route.
 * Full event management replaces this handler in F02.
 */
export async function eventsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.get('/api/organizer/events', { preHandler: requireOrganizer }, async () => {
    return [];
  });
}
