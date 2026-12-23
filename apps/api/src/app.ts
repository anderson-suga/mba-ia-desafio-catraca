import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { HttpError } from './lib/errors.js';
import { pool } from './db/pool.js';
import { config } from './config.js';
import { authRoutes } from './modules/auth/routes.js';
import { eventsRoutes } from './modules/events/routes.js';
import { storefrontRoutes } from './modules/storefront/routes.js';
import { partnerRoutes } from './modules/partner/routes.js';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { checkinRoutes } from './modules/checkin/routes.js';
import { cancellationRoutes } from './modules/cancellation/routes.js';

const webDist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../web/dist',
);

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV !== 'test',
    bodyLimit: 64 * 1024,
  });

  await app.register(cookie);

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HttpError) {
      return reply
        .code(err.statusCode)
        .header('Cache-Control', 'no-store')
        .send({ error: err.error });
    }
    const e = err as { statusCode?: number; name?: string; code?: string };
    if (e.statusCode === 400 && e.name === 'SyntaxError') {
      return reply
        .code(422)
        .header('Cache-Control', 'no-store')
        .send({ error: 'invalid_request' });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 400 && status < 500) {
      return reply
        .code(status)
        .header('Cache-Control', 'no-store')
        .send({ error: (err as { code?: string }).code ?? 'error' });
    }
    app.log?.error?.(err);
    return reply.code(500).header('Cache-Control', 'no-store').send({ error: 'internal_error' });
  });

  app.get('/api/health', async (_req, reply) => {
    let dbReady = false;
    try {
      await pool.query('SELECT 1');
      dbReady = true;
    } catch {
      dbReady = false;
    }
    reply.header('Cache-Control', 'no-store');
    return { status: dbReady ? 'ok' : 'degraded', db: dbReady };
  });

  // Feature routes are registered below.
  await app.register(authRoutes);
  await app.register(eventsRoutes);
  await app.register(storefrontRoutes);
  await app.register(partnerRoutes);
  await app.register(dashboardRoutes);
  await app.register(checkinRoutes);
  await app.register(cancellationRoutes);

  await app.register(fastifyStatic, {
    root: webDist,
    prefix: '/',
    index: ['index.html'],
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) {
      return reply
        .code(404)
        .header('Cache-Control', 'no-store')
        .send({ error: 'not_found' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return reply.code(404).header('Cache-Control', 'no-store').send({ error: 'not_found' });
    }
    return reply.type('text/html').sendFile('index.html');
  });

  return app;
}
