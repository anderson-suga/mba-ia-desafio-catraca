import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { formatBRL } from '@catraca/shared';
import { ApiError } from '../../lib/api.js';
import { getEventDashboard, type DashboardDto } from './api.js';

/**
 * R12 event dashboard: six indicators for the organizer manage page.
 * Rendered inside the reserved `data-slot="dashboard"` wrapper.
 */
export function EventDashboardPanel() {
  const { id = '' } = useParams<{ id: string }>();

  const [metrics, setMetrics] = useState<DashboardDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setMetrics(null);
      setError('Evento não encontrado.');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getEventDashboard(id)
      .then((data) => {
        if (!cancelled) setMetrics(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setError('Evento não encontrado.');
        } else if (err instanceof ApiError && err.status === 403) {
          setError('Você não tem permissão para ver este painel.');
        } else {
          setError('Não foi possível carregar o painel do evento.');
        }
        setMetrics(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <section aria-label="Painel do evento">
      <h2>Painel do evento</h2>
      {loading && <p className="muted">Carregando indicadores…</p>}
      {error && <p className="error">{error}</p>}
      {metrics && (
        <div className="metrics">
          <div className="metric">
            <div className="value">{metrics.confirmed}</div>
            <div>Confirmados</div>
          </div>
          <div className="metric">
            <div className="value">{metrics.pending}</div>
            <div>Pendentes</div>
          </div>
          <div className="metric">
            <div className="value">{metrics.checkIns}</div>
            <div>Check-ins</div>
          </div>
          <div className="metric">
            <div className="value">{metrics.availableSeats}</div>
            <div>Vagas disponíveis</div>
          </div>
          <div className="metric">
            <div className="value">{formatBRL(metrics.revenueCents)}</div>
            <div>Receita</div>
          </div>
          <div className="metric">
            <div className="value">{metrics.refunded}</div>
            <div>Estornados</div>
          </div>
        </div>
      )}
    </section>
  );
}
