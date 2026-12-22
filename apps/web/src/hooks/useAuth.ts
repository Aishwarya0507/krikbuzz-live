import { useCallback, useEffect, useState } from 'react';
import type { AuthResponse, PublicUser } from '@krikbuzz/shared';

export function useAuth() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include'
    })
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as AuthResponse;
          setUser(data.user);
          setToken(data.token);
        }
      })
      .catch(() => {
        // Not signed in
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    setError(null);
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name, email, password })
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message ?? 'Signup failed';
      setError(msg);
      throw new Error(msg);
    }
    const auth = data as AuthResponse;
    setUser(auth.user);
    setToken(auth.token);
    return auth;
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message ?? 'Login failed';
      setError(msg);
      throw new Error(msg);
    }
    const auth = data as AuthResponse;
    setUser(auth.user);
    setToken(auth.token);
    return auth;
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    setUser(null);
    setToken(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { user, token, loading, error, signup, login, logout, clearError };
}
