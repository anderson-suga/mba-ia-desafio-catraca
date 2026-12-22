import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.js';
import { ApiError } from '../lib/api.js';

export default function RegisterPage() {
  const { user, loading, register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) navigate('/', { replace: true });
  }, [loading, user, navigate]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register(name, email, password);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Já existe uma conta com este e-mail.');
      } else if (err instanceof ApiError && err.status === 422) {
        setError('Verifique os campos: nome obrigatório, e-mail válido e senha com pelo menos 8 caracteres.');
      } else {
        setError('Não foi possível criar a conta. Tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card form">
      <h1>Criar conta</h1>
      <form onSubmit={onSubmit}>
        <label htmlFor="register-name">Nome</label>
        <input
          id="register-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoComplete="name"
        />
        <label htmlFor="register-email">E-mail</label>
        <input
          id="register-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
        />
        <label htmlFor="register-password">Senha (mínimo 8 caracteres)</label>
        <input
          id="register-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          autoComplete="new-password"
        />
        {error && <p className="error">{error}</p>}
        <p>
          <button type="submit" disabled={busy}>
            {busy ? 'Criando…' : 'Criar conta'}
          </button>
        </p>
      </form>
      <p className="muted">
        Já tem conta? <Link to="/login">Entrar</Link>
      </p>
    </div>
  );
}
