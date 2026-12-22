import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import { forbidden, unauthorized } from '../../lib/errors.js';
import { SESSION_COOKIE, findUserBySessionToken, type SessionUser } from './session.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

async function loadSessionUser(req: FastifyRequest): Promise<SessionUser | null> {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  return findUserBySessionToken(token);
}

export const requireAuth: preHandlerHookHandler = async (req) => {
  const user = await loadSessionUser(req);
  if (!user) throw unauthorized();
  req.user = user;
};

export const requireParticipant: preHandlerHookHandler = async (req) => {
  const user = await loadSessionUser(req);
  if (!user) throw unauthorized();
  if (user.role !== 'participant') throw forbidden();
  req.user = user;
};

export const requireOrganizer: preHandlerHookHandler = async (req) => {
  const user = await loadSessionUser(req);
  if (!user) throw unauthorized();
  if (user.role !== 'organizer') throw forbidden();
  req.user = user;
};
