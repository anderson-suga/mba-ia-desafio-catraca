import { Link, Route, Routes } from 'react-router-dom';

export default function App() {
  return (
    <>
      <header className="site">
        <div className="container">
          <Link to="/" className="brand">
            Catraca
          </Link>
          <nav>
            <Link to="/">Eventos</Link>
          </nav>
        </div>
      </header>
      <main className="container">
        <Routes>
          <Route
            path="/"
            element={
              <div className="card">
                <h1>Catraca</h1>
                <p className="muted">Vitrine de eventos em breve.</p>
              </div>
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
    </>
  );
}
