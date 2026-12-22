import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatBRL } from '@catraca/shared';
import { ApiError } from '../lib/api.js';
import {
  createMyEvent,
  listMyEvents,
  type OrganizerEvent,
} from '../features/events/api.js';
import { parsePriceToCents, toIsoFromDatetimeLocal } from '../features/events/price.js';

const EVENT_STATUS_LABELS: Record<OrganizerEvent['status'], string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export default function OrganizerHomePage() {
  const navigate = useNavigate();
  const [events, setEvents] = useState<OrganizerEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('50');
  const [price, setPrice] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      setEvents(await listMyEvents());
    } catch {
      setListError('Não foi possível carregar seus eventos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    const iso = toIsoFromDatetimeLocal(startsAt);
    const priceCents = parsePriceToCents(price);
    const capacityNum = Number(capacity);

    if (!name.trim() || !location.trim()) {
      setFormError('Preencha nome e local.');
      return;
    }
    if (!iso) {
      setFormError('Informe a data e a hora de início.');
      return;
    }
    if (!Number.isInteger(capacityNum) || capacityNum < 1) {
      setFormError('Lotação deve ser um inteiro maior ou igual a 1.');
      return;
    }
    if (priceCents === null) {
      setFormError('Preço inválido. Use valores como 100, 100,00 ou 150.00.');
      return;
    }

    setBusy(true);
    try {
      const created = await createMyEvent({
        name: name.trim(),
        startsAt: iso,
        location: location.trim(),
        capacity: capacityNum,
        priceCents,
      });
      navigate(`/organizer/events/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setFormError('Verifique os campos: nome, data futura, local, lotação e preço.');
      } else {
        setFormError('Não foi possível criar o evento. Tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h1>Área do organizador</h1>
        <p className="muted">Gerencie seus eventos: crie, edite e publique.</p>
      </div>

      <div className="card form" style={{ maxWidth: 520 }}>
        <h2>Novo evento</h2>
        <form onSubmit={onCreate}>
          <label htmlFor="event-name">Nome</label>
          <input
            id="event-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <label htmlFor="event-starts-at">Início</label>
          <input
            id="event-starts-at"
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
          />
          <label htmlFor="event-location">Local</label>
          <input
            id="event-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            required
          />
          <label htmlFor="event-capacity">Lotação</label>
          <input
            id="event-capacity"
            type="number"
            min={1}
            step={1}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            required
          />
          <label htmlFor="event-price">Preço (R$)</label>
          <input
            id="event-price"
            inputMode="decimal"
            placeholder="100,00"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
          />
          {formError && <p className="error">{formError}</p>}
          <p>
            <button type="submit" disabled={busy}>
              {busy ? 'Criando…' : 'Criar evento'}
            </button>
          </p>
        </form>
      </div>

      <div className="card">
        <h2>Meus eventos</h2>
        {listError && <p className="error">{listError}</p>}
        {loading && <p className="muted">Carregando…</p>}
        {!loading && events.length === 0 && !listError && (
          <p className="muted">Nenhum evento ainda. Crie o primeiro acima.</p>
        )}
        {!loading && events.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Início</th>
                <th>Local</th>
                <th>Lotação</th>
                <th>Preço</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {events.map((evt) => (
                <tr key={evt.id}>
                  <td>
                    <Link to={`/organizer/events/${evt.id}`}>{evt.name}</Link>
                  </td>
                  <td>{new Date(evt.startsAt).toLocaleString('pt-BR')}</td>
                  <td>{evt.location}</td>
                  <td>{evt.capacity}</td>
                  <td>{formatBRL(evt.priceCents)}</td>
                  <td>
                    <span className={`badge ${evt.status}`}>{EVENT_STATUS_LABELS[evt.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
