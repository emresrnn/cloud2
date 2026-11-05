import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { t } from '../lib/strings';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? -1;
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await login(username, password);
      else await register(username, email, password);
      // Go back only if the previous entry is inside the app.
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (typeof from === 'string') navigate(from);
      else if (idx > 0) navigate(-1);
      else navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const isLogin = mode === 'login';
  return (
    <form className="auth" onSubmit={submit}>
      <h1 className="page-title">{isLogin ? t.login : t.register}</h1>
      <label>
        <span>{isLogin ? 'Username or email' : 'Username'}</span>
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus />
      </label>
      {!isLogin && (
        <label>
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
      )}
      <label>
        <span>Password</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={isLogin ? 'current-password' : 'new-password'}
          minLength={isLogin ? undefined : 8}
          required
        />
        {!isLogin && <small className="muted">At least 8 characters.</small>}
      </label>
      {error && <p className="form-error">{error}</p>}
      <button className="btn" disabled={busy}>
        {isLogin ? t.login : t.register}
      </button>
      <p className="muted">
        {isLogin ? (
          <>
            No account? <Link to="/register">{t.register}</Link>
          </>
        ) : (
          <>
            Have an account? <Link to="/login">{t.login}</Link>
          </>
        )}
      </p>
    </form>
  );
}
