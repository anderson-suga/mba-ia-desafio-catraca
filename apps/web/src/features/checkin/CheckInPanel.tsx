import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { postCheckIn } from './api.js';

export function CheckInPanel() {
  const { id: eventId = '' } = useParams<{ id: string }>();
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [ok, setOk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setOk(null);
    if (!eventId) return;
    setBusy(true);
    try {
      const result = await postCheckIn(eventId, code);
      setMessage(result.message);
      setOk(result.ok);
    } catch {
      setMessage('Não foi possível realizar o check-in.');
      setOk(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card form" style={{ maxWidth: 520 }}>
      <h2>Check-in na portaria</h2>
      <form onSubmit={onSubmit}>
        <label htmlFor="checkin-code">Código do ingresso</label>
        <input
          id="checkin-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Ex.: ABC12345"
          autoComplete="off"
          required
        />
        {message !== null && (
          <p className={ok ? 'success' : 'error'} data-testid="checkin-message">
            {message}
          </p>
        )}
        <p className="row">
          <button type="submit" disabled={busy || code.trim().length === 0}>
            {busy ? 'Verificando…' : 'Fazer check-in'}
          </button>
        </p>
      </form>
    </div>
  );
}
