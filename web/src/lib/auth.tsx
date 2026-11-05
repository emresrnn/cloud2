import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { PublicUser } from '@esp/shared';
import { api } from './api';
import { reconnectSocket } from './socket';

interface AuthState {
  user: PublicUser | null;
  ready: boolean;
  login(login: string, password: string): Promise<void>;
  register(username: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api<{ user: PublicUser | null }>('/api/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  const login = useCallback(async (loginName: string, password: string) => {
    const r = await api<{ user: PublicUser }>('/api/auth/login', { method: 'POST', json: { login: loginName, password } });
    setUser(r.user);
    reconnectSocket();
  }, []);

  const register = useCallback(async (username: string, email: string, password: string) => {
    const r = await api<{ user: PublicUser }>('/api/auth/register', { method: 'POST', json: { username, email, password } });
    setUser(r.user);
    reconnectSocket();
  }, []);

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST', json: {} });
    setUser(null);
    reconnectSocket();
  }, []);

  return <Ctx.Provider value={{ user, ready, login, register, logout }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
