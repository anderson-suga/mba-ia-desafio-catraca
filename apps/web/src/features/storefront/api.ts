import type { PurchaseResponseDto, TicketStatus } from '@catraca/shared';
import { api } from '../../lib/api.js';

export interface PublicEvent {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  priceCents: number;
  capacity: number;
  availableSeats: number;
  status?: string;
}

export interface MyTicket {
  id: string;
  code: string;
  eventId: string;
  eventName: string;
  status: TicketStatus;
  priceCents: number;
  checkedIn: boolean;
}

export interface PurchaseBody {
  buyerEmail?: string;
  cardNumber: string;
}

export function listPublishedEvents(): Promise<PublicEvent[]> {
  return api<PublicEvent[]>('/api/events');
}

export function getPublishedEvent(id: string): Promise<PublicEvent> {
  return api<PublicEvent>(`/api/events/${encodeURIComponent(id)}`);
}

export function purchaseTicket(
  eventId: string,
  body: PurchaseBody,
): Promise<PurchaseResponseDto> {
  return api<PurchaseResponseDto>(`/api/events/${encodeURIComponent(eventId)}/purchases`, {
    method: 'POST',
    body,
  });
}

export function listMyTickets(): Promise<MyTicket[]> {
  return api<MyTicket[]>('/api/my-tickets');
}
