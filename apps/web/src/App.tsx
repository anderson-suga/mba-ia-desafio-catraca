import { Link, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './features/auth/AuthContext.js';
import { RequireAuth, RequireRole } from './features/auth/guards.js';
import LoginPage from './pages/LoginPage.js';
import RegisterPage from './pages/RegisterPage.js';
import HomePage from './pages/HomePage.js';
import EventDetailPage from './pages/EventDetailPage.js';
import OrganizerHomePage from './pages/OrganizerHomePage.js';
import EventManagePage from './pages/EventManagePage.js';
import MyTicketsPage from './pages/MyTicketsPage.js';

function Header() {
  const { user, loading, logout } = useAuth();
  return (
    <header className="site">
      <div className="container">
        <Link to="/" className="brand">
          Catraca
        </Link>
        <nav>
          <Link to="/">Eventos</Link>
          {user?.role === 'organizer' && <Link to="/organizer">Área do organizador</Link>}
          <Link to="/my-tickets">Meus ingressos</Link>
          {!loading && !user && (
            <>
              <Link to="/login">Entrar</Link>
              <Link to="/register">Criar conta</Link>
            </>
          )}
          {!loading && user && (
            <>
              <span className="muted">{user.name}</span>
              <button type="button" className="secondary" onClick={() => void logout()}>
                Sair
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Header />
      <main className="container">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route
            path="/my-tickets"
            element={
              <RequireAuth>
                <MyTicketsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/organizer"
            element={
              <RequireRole role="organizer">
                <OrganizerHomePage />
              </RequireRole>
            }
          />
          <Route
            path="/organizer/events/:id"
            element={
              <RequireRole role="organizer">
                <EventManagePage />
              </RequireRole>
            }
          />
          <Route
            path="*"
            element={
              <div className="card">
                <h1>Página não encontrada</h1>
              </div>
            }
          />
        </Routes>
      </main>
    </AuthProvider>
  );
}
