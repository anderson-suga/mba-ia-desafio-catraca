import { api } from '../../lib/api.js';

export interface CancelEventResult {
  status: 'cancelled';
  refunded: number;
  cancelled: number;
}

/** Irreversible cancellation of a published event (R11). */
export function cancelMyEvent(id: string): Promise<CancelEventResult> {
  return api<CancelEventResult>(`/api/organizer/events/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
  });
}
