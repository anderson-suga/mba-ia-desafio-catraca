import type pg from 'pg';
import { hashPassword } from '../lib/password.js';
import { newUserId } from '../lib/ids.js';

interface SeedUser {
  name: string;
  email: string;
  password: string;
  role: 'organizer' | 'participant';
}

export const SEED_USERS: SeedUser[] = [
  {
    name: 'Organizador A',
    email: 'orga@catraca.dev',
    password: 'OrgA@123',
    role: 'organizer',
  },
  {
    name: 'Organizador B',
    email: 'orgb@catraca.dev',
    password: 'OrgB@123',
    role: 'organizer',
  },
  {
    name: 'Participante',
    email: 'participante@catraca.dev',
    password: 'Part@123',
    role: 'participant',
  },
];

/** Idempotent seed: 2 organizers + 1 participant. No sample events. */
export async function seedUsers(client: pg.Pool | pg.PoolClient): Promise<void> {
  for (const user of SEED_USERS) {
    const passwordHash = await hashPassword(user.password);
    await client.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role = EXCLUDED.role`,
      [newUserId(), user.name, user.email.toLowerCase(), passwordHash, user.role],
    );
  }
}
