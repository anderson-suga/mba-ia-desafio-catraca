import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import { config } from '../../config.js';
import { unauthorized } from '../../lib/errors.js';
import { safeEqualStrings } from '../../lib/password.js';

const API_KEY_HEADER = 'x-api-key';

/**
 * Fixed partner API auth: every route requires `X-Api-Key` matched against
 * `PARTNER_API_KEY` with `crypto.timingSafeEqual` (length checked first).
 * Missing or invalid key -> 401 {"error":"unauthorized"}. No session cookie.
 */
export const requirePartnerApiKey: preHandlerHookHandler = async (req: FastifyRequest) => {
  const raw = req.headers[API_KEY_HEADER];
  const provided = Array.isArray(raw) ? raw[0] : raw;
  if (typeof provided !== 'string' || provided.length === 0) throw unauthorized();
  if (!safeEqualStrings(provided, config.PARTNER_API_KEY)) throw unauthorized();
};
