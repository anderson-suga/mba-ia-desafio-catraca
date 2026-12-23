import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.js';
import { ApiError } from '../lib/api.js';

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const requestedFrom = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    if (!loading && user) {
      const fallback = user.role === 'organizer' ? '/organizer' : '/';
      navigate(requestedFrom ?? fallback, { replace: true });
    }
  }, [loading, user, navigate, requestedFrom]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const logged = await login(email, password);
      const fallback = logged.role === 'organizer' ? '/organizer' : '/';
      navigate(requestedFrom ?? fallback, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('E-mail ou senha inválidos.');
      } else if (err instanceof ApiError && err.status === 422) {
        setError('Informe e-mail e senha válidos.');
      } else {
        setError('Não foi possível entrar. Tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card form">
      <h1>Entrar</h1>
      <form onSubmit={onSubmit}>
        <label htmlFor="login-email">E-mail</label>
        <input
          id="login-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
        />
        <label htmlFor="login-password">Senha</label>
        <input
          id="login-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
        {error && <p className="error">{error}</p>}
        <p>
          <button type="submit" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </p>
      </form>
      <p className="muted">
        Não tem conta? <Link to="/register">Criar conta</Link>
      </p>
    </div>
  );
}
