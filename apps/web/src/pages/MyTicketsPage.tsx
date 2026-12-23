import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TICKET_STATUS_LABELS, formatBRL, type TicketStatus } from '@catraca/shared';
import { listMyTickets, type MyTicket } from '../features/storefront/api.js';

function StatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`badge ${status}`}>{TICKET_STATUS_LABELS[status] ?? status}</span>;
}

export default function MyTicketsPage() {
  const [tickets, setTickets] = useState<MyTicket[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await listMyTickets();
        if (!cancelled) setTickets(list);
      } catch {
        if (!cancelled) setLoadError('Não foi possível carregar seus ingressos.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="card">
      <h1>Meus ingressos</h1>

      {loadError && <p className="error">{loadError}</p>}

      {tickets === null && !loadError && <p className="muted">Carregando…</p>}

      {tickets !== null && tickets.length === 0 && (
        <p className="muted">
          Você ainda não tem ingressos. <Link to="/">Ver eventos</Link>
        </p>
      )}

      {tickets !== null && tickets.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Evento</th>
              <th>Status</th>
              <th>Código</th>
              <th>Preço</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((ticket) => (
              <tr key={ticket.id}>
                <td>
                  <Link to={`/events/${ticket.eventId}`}>{ticket.eventName}</Link>
                  {ticket.checkedIn && <span className="badge confirmed">check-in</span>}
                </td>
                <td>
                  <StatusBadge status={ticket.status} />
                </td>
                <td>
                  <code data-testid="ticket-code">{ticket.code}</code>
                </td>
                <td>{formatBRL(ticket.priceCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
