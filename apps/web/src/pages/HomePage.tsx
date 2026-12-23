import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatBRL } from '@catraca/shared';
import { listPublishedEvents, type PublicEvent } from '../features/storefront/api.js';

function formatEventDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function HomePage() {
  const [events, setEvents] = useState<PublicEvent[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await listPublishedEvents();
        if (!cancelled) setEvents(list);
      } catch {
        if (!cancelled) setLoadError('Não foi possível carregar os eventos.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="card">
        <h1>Eventos</h1>
        <p className="muted">Escolha um evento e garanta seu ingresso.</p>
      </div>

      {loadError && (
        <div className="card">
          <p className="error">{loadError}</p>
        </div>
      )}

      {events === null && !loadError && (
        <div className="card">
          <p className="muted">Carregando…</p>
        </div>
      )}

      {events !== null && events.length === 0 && (
        <div className="card">
          <p className="muted">Nenhum evento publicado no momento.</p>
        </div>
      )}

      <div className="grid">
        {events?.map((event) => (
          <div className="card" key={event.id}>
            <h2 style={{ marginTop: 0 }}>{event.name}</h2>
            <p className="muted">{formatEventDate(event.startsAt)}</p>
            <p className="muted">{event.location}</p>
            <p>
              <strong>{formatBRL(event.priceCents)}</strong>
            </p>
            <p className="muted">
              {event.availableSeats > 0
                ? `${event.availableSeats} vaga(s) disponível(is)`
                : null}
            </p>
            {event.availableSeats === 0 ? (
              <p className="error">Ingressos esgotados</p>
            ) : (
              <p>
                <Link className="btn" to={`/events/${event.id}`}>
                  Comprar ingresso
                </Link>
              </p>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
