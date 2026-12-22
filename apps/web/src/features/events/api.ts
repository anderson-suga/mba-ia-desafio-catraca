import type { EventStatus } from '@catraca/shared';
import { api } from '../../lib/api.js';

export interface OrganizerEvent {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
}

export interface CreateEventBody {
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
}

export interface PatchEventBody {
  name?: string;
  startsAt?: string;
  location?: string;
  capacity?: number;
  priceCents?: number;
}

export function listMyEvents(): Promise<OrganizerEvent[]> {
  return api<OrganizerEvent[]>('/api/organizer/events');
}

export function getMyEvent(id: string): Promise<OrganizerEvent> {
  return api<OrganizerEvent>(`/api/organizer/events/${encodeURIComponent(id)}`);
}

export function createMyEvent(body: CreateEventBody): Promise<OrganizerEvent> {
  return api<OrganizerEvent>('/api/organizer/events', { method: 'POST', body });
}

export function patchMyEvent(id: string, body: PatchEventBody): Promise<OrganizerEvent> {
  return api<OrganizerEvent>(`/api/organizer/events/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  });
}

export function publishMyEvent(id: string): Promise<OrganizerEvent> {
  return api<OrganizerEvent>(`/api/organizer/events/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
  });
}
