import { api } from '../../lib/api.js';

export interface CheckInResult {
  message: string;
  ok: boolean;
}

export function postCheckIn(eventId: string, code: string): Promise<CheckInResult> {
  return api<CheckInResult>(
    `/api/organizer/events/${encodeURIComponent(eventId)}/check-in`,
    { method: 'POST', body: { code } },
  );
}
