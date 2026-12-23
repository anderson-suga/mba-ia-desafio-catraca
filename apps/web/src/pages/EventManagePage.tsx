import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatBRL } from '@catraca/shared';
import { ApiError } from '../lib/api.js';
import {
  getMyEvent,
  patchMyEvent,
  publishMyEvent,
  type OrganizerEvent,
} from '../features/events/api.js';
import {
  formatCentsToReaisInput,
  parsePriceToCents,
  toDatetimeLocalValue,
  toIsoFromDatetimeLocal,
} from '../features/events/price.js';
import {
  CancelEventSlot,
  CheckInSlot,
  EventDashboardSlot,
} from './EventManageSlots.js';

const EVENT_STATUS_LABELS: Record<OrganizerEvent['status'], string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export default function EventManagePage() {
  const { id = '' } = useParams<{ id: string }>();

  const [event, setEvent] = useState<OrganizerEvent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [dashboardVersion, setDashboardVersion] = useState(0);

  const applyEvent = useCallback((evt: OrganizerEvent) => {
    setEvent(evt);
    setName(evt.name);
    setStartsAt(toDatetimeLocalValue(evt.startsAt));
    setLocation(evt.location);
    setCapacity(String(evt.capacity));
    setPrice(formatCentsToReaisInput(evt.priceCents));
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      applyEvent(await getMyEvent(id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setLoadError('Evento não encontrado.');
      } else if (err instanceof ApiError && err.status === 403) {
        setLoadError('Você não tem permissão para ver este evento.');
      } else {
        setLoadError('Não foi possível carregar o evento.');
      }
    } finally {
      setLoading(false);
    }
  }, [id, applyEvent]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);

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
      applyEvent(
        await patchMyEvent(id, {
          name: name.trim(),
          startsAt: iso,
          location: location.trim(),
          capacity: capacityNum,
          priceCents,
        }),
      );
      setFormSuccess('Evento atualizado.');
      setDashboardVersion((v) => v + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setFormError('Dados inválidos: a data de início deve ser futura.');
      } else if (err instanceof ApiError && err.status === 409) {
        setFormError(
          'Alteração bloqueada: evento cancelado ou lotação menor que os ingressos ocupados.',
        );
      } else if (err instanceof ApiError && err.status === 404) {
        setLoadError('Evento não encontrado.');
      } else {
        setFormError('Não foi possível salvar o evento.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function onPublish() {
    setFormError(null);
    setFormSuccess(null);
    setPublishBusy(true);
    try {
      applyEvent(await publishMyEvent(id));
      setFormSuccess('Evento publicado.');
      setDashboardVersion((v) => v + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setFormError('Somente eventos em rascunho podem ser publicados.');
      } else if (err instanceof ApiError && err.status === 404) {
        setLoadError('Evento não encontrado.');
      } else {
        setFormError('Não foi possível publicar o evento.');
      }
    } finally {
      setPublishBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="card">
        <p className="muted">Carregando…</p>
      </div>
    );
  }

  if (loadError || !event) {
    return (
      <div className="card">
        <h1>Evento</h1>
        <p className="error">{loadError ?? 'Evento não encontrado.'}</p>
        <p>
          <Link to="/organizer">Voltar para meus eventos</Link>
        </p>
      </div>
    );
  }

  const isCancelled = event.status === 'cancelled';
  const readOnly = isCancelled;

  return (
    <>
      <div className="card">
        <p>
          <Link to="/organizer">← Meus eventos</Link>
        </p>
        <h1>{event.name}</h1>
        <p className="muted">
          Status: <span className={`badge ${event.status}`}>{EVENT_STATUS_LABELS[event.status]}</span>
          {' · '}
          Preço atual: {formatBRL(event.priceCents)}
        </p>
      </div>

      <div className="card form" style={{ maxWidth: 520 }}>
        <h2>Editar evento</h2>
        {isCancelled && (
          <p className="muted">
            Evento cancelado: edição e publicação estão bloqueadas.
          </p>
        )}
        <form onSubmit={onSave}>
          <label htmlFor="manage-name">Nome</label>
          <input
            id="manage-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={readOnly}
            required
          />
          <label htmlFor="manage-starts-at">Início</label>
          <input
            id="manage-starts-at"
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            disabled={readOnly}
            required
          />
          <label htmlFor="manage-location">Local</label>
          <input
            id="manage-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            disabled={readOnly}
            required
          />
          <label htmlFor="manage-capacity">Lotação</label>
          <input
            id="manage-capacity"
            type="number"
            min={1}
            step={1}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            disabled={readOnly}
            required
          />
          <label htmlFor="manage-price">Preço (R$)</label>
          <input
            id="manage-price"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={readOnly}
            required
          />
          {formError && <p className="error">{formError}</p>}
          {formSuccess && <p className="success">{formSuccess}</p>}
          <p className="row">
            <button type="submit" disabled={busy || readOnly}>
              {busy ? 'Salvando…' : 'Salvar alterações'}
            </button>
            {event.status === 'draft' && (
              <button
                type="button"
                className="secondary"
                onClick={() => void onPublish()}
                disabled={publishBusy || readOnly}
              >
                {publishBusy ? 'Publicando…' : 'Publicar'}
              </button>
            )}
          </p>
        </form>
      </div>

      <div className="slot" data-slot="dashboard">
        <EventDashboardSlot key={dashboardVersion} />
      </div>
      <div className="slot" data-slot="checkin">
        <CheckInSlot />
      </div>
      <div className="slot" data-slot="cancel">
        <CancelEventSlot key={event.status} />
      </div>
    </>
  );
}
