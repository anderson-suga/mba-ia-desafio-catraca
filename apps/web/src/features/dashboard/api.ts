import type { DashboardDto } from '@catraca/shared';
import { api } from '../../lib/api.js';

export type { DashboardDto };

export function getEventDashboard(eventId: string): Promise<DashboardDto> {
  return api<DashboardDto>(`/api/organizer/events/${encodeURIComponent(eventId)}/dashboard`);
}
