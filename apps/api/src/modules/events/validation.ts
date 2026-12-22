import { z } from 'zod';

const nameSchema = z.string().trim().min(1).max(200);
const locationSchema = z.string().trim().min(1).max(300);
const capacitySchema = z.number().int().min(1);
const priceCentsSchema = z.number().int().positive();

/** Accepts ISO-8601 strings (with or without offset) and keeps them as strings. */
const startsAtSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'invalid datetime' });

export const createEventSchema = z.object({
  name: nameSchema,
  startsAt: startsAtSchema,
  location: locationSchema,
  capacity: capacitySchema,
  priceCents: priceCentsSchema,
});

export const patchEventSchema = z.object({
  name: nameSchema.optional(),
  startsAt: startsAtSchema.optional(),
  location: locationSchema.optional(),
  capacity: capacitySchema.optional(),
  priceCents: priceCentsSchema.optional(),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type PatchEventInput = z.infer<typeof patchEventSchema>;

/** R01: `startsAt` must be strictly in the future when set or changed. */
export function isFutureDate(value: string): boolean {
  return Date.parse(value) > Date.now();
}
