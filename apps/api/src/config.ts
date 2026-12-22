import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  COOKIE_SECURE: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  PARTNER_API_KEY: z.string().default('catraca-partner-dev-key-2026'),
  GATEWAY_FAST_MIN_MS: z.coerce.number().default(2000),
  GATEWAY_FAST_MAX_MS: z.coerce.number().default(4500),
  GATEWAY_SLOW_MIN_MS: z.coerce.number().default(30000),
  GATEWAY_SLOW_MAX_MS: z.coerce.number().default(39000),
  SESSION_TTL_HOURS: z.coerce.number().default(72),
});

export type Config = z.infer<typeof envSchema>;

export const config: Config = envSchema.parse(process.env);
