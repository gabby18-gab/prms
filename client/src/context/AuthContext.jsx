import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setUnauthorizedHandler } from '../lib/api.js';

const AuthContext = createContext(null);

const EMPTY_PROVIDER = {
  activeProvider: 'ANDROID_MANAGEMENT',
  isDemo: false,
  demoEnabled: false,
  androidConfigured: false,
  androidEnterpriseName: null,
  androidLastError: null,
};

function normalizeProvider(provider) {
  if (!provider) return EMPTY_PROVIDER;
  const activeProvider = provider.activeProvider || 'ANDROID_MANAGEMENT';
  return {
    activeProvider,
    isDemo: provider.isDemo ?? false,
    demoEnabled: provider.demoEnabled ?? false,
    androidConfigured:
      provider.androidConfigured ?? Boolean(provider.android?.configured),
    androidEnterpriseName:
      provider.androidEnterpriseName ?? provider.android?.enterpriseName ?? null,
    androidLastError: provider.androidLastError ?? provider.android?.lastError ?? null,
  };
}

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [provider, setProvider] = useState(EMPTY_PROVIDER);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState(null);
  const mounted = useRef(true);

  const applySession = useCallback((payload) => {
    setAdmin(payload?.admin || null);
    setProvider(normalizeProvider(payload?.provider));
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      applySession(data);
      setSessionNotice(null);
      return data?.admin || null;
    } catch {
      applySession(null);
      return null;
    }
  }, [applySession]);

  useEffect(() => {
    mounted.current = true;
    (async () => {
      await refreshSession();
      if (mounted.current) setLoading(false);
    })();
    return () => {
      mounted.current = false;
    };
  }, [refreshSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAdmin((current) => {
        if (current) setSessionNotice('Your session ended. Please sign in again.');
        return null;
      });
      setProvider(EMPTY_PROVIDER);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(
    async (email, password) => {
      const { data } = await api.post('/auth/login', { email, password });
      applySession(data);
      setSessionNotice(null);
      return data.admin;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Even if the request fails (for example the session already expired),
      // the local state is cleared so the UI never claims to be signed in.
    }
    applySession(null);
    setSessionNotice(null);
  }, [applySession]);

  const value = useMemo(
    () => ({
      admin,
      provider,
      loading,
      sessionNotice,
      login,
      logout,
      refreshSession,
      refreshProvider: refreshSession,
      setProviderFromPayload: (payload) => setProvider(normalizeProvider(payload)),
    }),
    [admin, provider, loading, sessionNotice, login, logout, refreshSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
