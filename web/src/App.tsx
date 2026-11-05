import { Link, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { GAMES } from '@esp/shared';
import { useAuth } from './lib/auth';
import { t } from './lib/strings';
import { AuthPage } from './pages/AuthPage';
import { MatchesPage } from './pages/MatchesPage';
import { MatchPage } from './pages/MatchPage';
import { PlayerPage } from './pages/PlayerPage';
import { TeamPage } from './pages/TeamPage';

export function App() {
  return (
    <>
      <Header />
      <main className="page">
        <Routes>
          <Route path="/" element={<MatchesPage />} />
          <Route path="/match/:game/:id" element={<MatchPage />} />
          <Route path="/player/:game/:id" element={<PlayerPage />} />
          <Route path="/team/:game/:id" element={<TeamPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="*" element={<p className="muted">{t.notFound}</p>} />
        </Routes>
      </main>
    </>
  );
}

function Header() {
  const { user, logout } = useAuth();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const game = pathname === '/' ? params.get('game') : null;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand">
          <span className="brand-dot" aria-hidden />
          {t.siteName}
        </Link>
        <nav className="gamenav" aria-label="Games">
          <Link to="/" className={pathname === '/' && !game ? 'active' : ''}>
            {t.allGames}
          </Link>
          {GAMES.map((g) => (
            <Link key={g.id} to={`/?game=${g.id}`} className={game === g.id ? 'active' : ''}>
              {g.short}
            </Link>
          ))}
        </nav>
        <div className="account">
          {user ? (
            <>
              <span className="muted">{user.username}</span>
              <button className="linkbtn" onClick={() => void logout()}>
                {t.logout}
              </button>
            </>
          ) : (
            <>
              <Link to="/login">{t.login}</Link>
              <Link to="/register" className="btn btn-small">
                {t.register}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
