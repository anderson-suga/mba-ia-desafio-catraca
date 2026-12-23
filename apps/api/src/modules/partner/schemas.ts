import { z } from 'zod';

/**
 * Purchase body for `POST /api/partner/events/:eventId/purchases`.
 * Validated with `safeParse` inside the handler so Fastify/AJV never answers 400.
 */
export const purchaseBodySchema = z.object({
  buyerEmail: z.string().trim().email().max(320),
  cardNumber: z
    .string()
    .trim()
    .regex(/^\d{16}$/),
});

export type PurchaseBody = z.infer<typeof purchaseBodySchema>;
