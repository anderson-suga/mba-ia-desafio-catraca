import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth, type UserRole } from './AuthContext.js';

function LoadingCard() {
  return (
    <div className="card">
      <p className="muted">Carregando…</p>
    </div>
  );
}

function ForbiddenCard() {
  return (
    <div className="card">
      <h1>Acesso negado</h1>
      <p className="muted">Você não tem permissão para acessar esta área.</p>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingCard />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export function RequireRole({ role, children }: { role: UserRole; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingCard />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (user.role !== role) return <ForbiddenCard />;
  return <>{children}</>;
}
