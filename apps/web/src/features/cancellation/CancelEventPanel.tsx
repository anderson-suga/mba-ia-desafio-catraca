import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError } from '../../lib/api.js';
import { getMyEvent, type OrganizerEvent } from '../events/api.js';
import { cancelMyEvent } from './api.js';

/**
 * Cancellation panel for the event manage page (R11).
 *
 * Rendered inside `CancelEventSlot`, which owns no props, so the panel reads
 * the event id from the route and loads the current status itself. The button
 * is shown only for `published` events; after a successful cancel the page is
 * reloaded so the manage form reflects the frozen `cancelled` state.
 */
export function CancelEventPanel() {
  const { id = '' } = useParams<{ id: string }>();

  const [status, setStatus] = useState<OrganizerEvent['status'] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    void getMyEvent(id)
      .then((evt) => {
        if (!disposed) setStatus(evt.status);
      })
      .catch(() => {
        if (!disposed) setStatus(null);
      });
    return () => {
      disposed = true;
    };
  }, [id]);

  if (status !== 'published') return null;

  async function onConfirm() {
    setBusy(true);
    setError(null);
    try {
      await cancelMyEvent(id);
      // Manage page reloads with `status = 'cancelled'`: edit and publish stay disabled.
      window.location.reload();
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
        setError('O evento não pode mais ser cancelado.');
      } else if (err instanceof ApiError && err.status === 404) {
        setError('Evento não encontrado.');
      } else {
        setError('Não foi possível cancelar o evento.');
      }
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h2>Cancelar evento</h2>
      {!confirming ? (
        <>
          <p className="muted">
            O cancelamento é irreversível: o evento sai da vitrine, deixa de vender e não pode
            mais ser editado nem republicado. Ingressos confirmados são estornados e ingressos
            pendentes são cancelados.
          </p>
          <p className="row">
            <button type="button" className="danger" onClick={() => setConfirming(true)}>
              Cancelar evento
            </button>
          </p>
        </>
      ) : (
        <>
          <p>Cancelar este evento? Esta ação não pode ser desfeita.</p>
          {error && <p className="error">{error}</p>}
          <p className="row">
            <button type="button" className="danger" onClick={() => void onConfirm()} disabled={busy}>
              {busy ? 'Cancelando…' : 'Sim, cancelar evento'}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
              disabled={busy}
            >
              Voltar
            </button>
          </p>
        </>
      )}
    </div>
  );
}
