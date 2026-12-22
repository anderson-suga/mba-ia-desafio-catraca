import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatBRL } from '@catraca/shared';
import { ApiError } from '../lib/api.js';
import { useAuth } from '../features/auth/AuthContext.js';
import {
  getPublishedEvent,
  purchaseTicket,
  type PublicEvent,
} from '../features/storefront/api.js';

function formatEventDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function EventDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { user, loading: authLoading } = useAuth();

  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [buyerEmail, setBuyerEmail] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [purchased, setPurchased] = useState<{ code: string } | null>(null);
  const [soldOut, setSoldOut] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setEvent(await getPublishedEvent(id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setLoadError('Evento não encontrado.');
      } else {
        setLoadError('Não foi possível carregar o evento.');
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function onBuy(formEvent: FormEvent) {
    formEvent.preventDefault();
    setFormError(null);

    const digits = cardNumber.replace(/\D/g, '');
    if (!/^\d{16}$/.test(digits)) {
      setFormError('Informe o número do cartão com 16 dígitos.');
      return;
    }
    const email = buyerEmail.trim() || user?.email || '';
    if (!email) {
      setFormError('Informe o e-mail do comprador.');
      return;
    }

    setBusy(true);
    try {
      const result = await purchaseTicket(id, { buyerEmail: email, cardNumber: digits });
      setPurchased({ code: result.code });
      setEvent((prev) =>
        prev ? { ...prev, availableSeats: Math.max(0, prev.availableSeats - 1) } : prev,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSoldOut(true);
        setFormError('Ingressos esgotados');
      } else if (err instanceof ApiError && err.status === 422) {
        setFormError('Dados inválidos: confira o e-mail e o cartão com 16 dígitos.');
      } else if (err instanceof ApiError && err.status === 404) {
        setFormError('Ingressos esgotados');
      } else if (err instanceof ApiError && err.status === 401) {
        setFormError('Entre para comprar um ingresso.');
      } else {
        setFormError('Não foi possível concluir a compra. Tente novamente.');
      }
    } finally {
      setBusy(false);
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
          <Link to="/">Voltar para a vitrine</Link>
        </p>
      </div>
    );
  }

  const isSoldOut = soldOut || event.availableSeats === 0;

  return (
    <>
      <div className="card">
        <p>
          <Link to="/">← Eventos</Link>
        </p>
        <h1>{event.name}</h1>
        <p className="muted">{formatEventDate(event.startsAt)}</p>
        <p className="muted">{event.location}</p>
        <p>
          <strong>{formatBRL(event.priceCents)}</strong>
        </p>
        {isSoldOut ? (
          <p className="error">Ingressos esgotados</p>
        ) : (
          <p className="muted">{event.availableSeats} vaga(s) disponível(is)</p>
        )}
      </div>

      {purchased ? (
        <div className="card">
          <h2>Compra iniciada</h2>
          <p className="success">
            Ingresso criado. Código: <strong data-testid="ticket-code">{purchased.code}</strong>
          </p>
          <p>
            Status: <span className="badge pending">pendente</span>
          </p>
          <p className="muted">
            A confirmação pelo pagamento pode levar alguns instantes. Acompanhe em{' '}
            <Link to="/my-tickets">Meus ingressos</Link>.
          </p>
        </div>
      ) : isSoldOut ? (
        <div className="card">
          <h2>Comprar ingresso</h2>
          <p className="error">Ingressos esgotados</p>
        </div>
      ) : authLoading ? (
        <div className="card">
          <p className="muted">Carregando…</p>
        </div>
      ) : !user ? (
        <div className="card">
          <h2>Comprar ingresso</h2>
          <p className="muted">Entre com sua conta para comprar um ingresso.</p>
          <p>
            <Link className="btn" to="/login" state={{ from: `/events/${event.id}` }}>
              Entrar
            </Link>
          </p>
        </div>
      ) : user.role !== 'participant' ? (
        <div className="card">
          <h2>Comprar ingresso</h2>
          <p className="muted">Apenas participantes podem comprar ingressos.</p>
        </div>
      ) : (
        <div className="card form">
          <h2>Comprar ingresso</h2>
          <form onSubmit={onBuy}>
            <label htmlFor="buy-email">E-mail do comprador (opcional)</label>
            <input
              id="buy-email"
              type="email"
              value={buyerEmail}
              onChange={(e) => setBuyerEmail(e.target.value)}
              placeholder={user.email}
              autoComplete="email"
            />
            <label htmlFor="buy-card">Número do cartão (16 dígitos)</label>
            <input
              id="buy-card"
              inputMode="numeric"
              value={cardNumber}
              onChange={(e) => setCardNumber(e.target.value)}
              placeholder="0000000000000000"
              maxLength={16}
              required
              autoComplete="cc-number"
            />
            {formError && <p className="error">{formError}</p>}
            <p>
              <button type="submit" disabled={busy}>
                {busy ? 'Enviando…' : 'Comprar ingresso'}
              </button>
            </p>
          </form>
        </div>
      )}
    </>
  );
}
