export const TICKET_STATUSES = [
  'pending',
  'confirmed',
  'declined',
  'cancelled',
  'refunded',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const EVENT_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const TICKET_CHANNELS = ['web', 'partner'] as const;
export type TicketChannel = (typeof TICKET_CHANNELS)[number];

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

export const CARD_NUMBER_REGEX = /^\d{16}$/;

export const CHECKIN_MESSAGES = {
  invalidTicket: 'Ingresso inválido para este evento',
  eventCancelled: 'Evento cancelado',
  ticketNotConfirmed: 'Ingresso não confirmado',
  alreadyCheckedIn: 'Ingresso já utilizado',
  entryAllowed: 'Entrada liberada',
} as const;

export interface PublicEventDto {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  priceCents: number;
  capacity: number;
  availableSeats: number;
}

export interface PartnerEventDto {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

export interface TicketDto {
  id: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
  priceCents: number;
}

export interface PurchaseResponseDto {
  ticketId: string;
  code: string;
  status: 'pending';
}

export interface PartnerTicketDto {
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
}

export interface DashboardDto {
  confirmed: number;
  pending: number;
  checkIns: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

export const formatBRL = (cents: number): string =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
