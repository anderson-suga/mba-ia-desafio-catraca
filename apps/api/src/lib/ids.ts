import { randomBytes, randomUUID } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const newUserId = (): string => `usr_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
export const newEventId = (): string => `evt_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
export const newTicketId = (): string => `tkt_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
export const newJobId = (): string => `job_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
export const newSessionId = (): string => randomUUID().replace(/-/g, '').slice(0, 32);

/** 8-char unambiguous alphanumeric ticket code (CSPRNG). */
export function generateTicketCode(): string {
  const bytes = randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i += 1) {
    code += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return code;
}
