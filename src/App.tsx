import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { AdminLoginModal } from './components/AdminLoginModal';
import { AdminPortal } from './components/AdminPortal';
import { ClientPortal } from './components/ClientPortal';
import { CurrencySplashLoader } from './components/CurrencySplashLoader';
import { LandingAuthPage, type ClientAuthPayload } from './components/LandingAuthPage';
import {
  apiRequest,
  clearOfflineDashboardCache,
  loadOfflineDashboardCache,
  NetworkOfflineError,
  saveOfflineDashboardCache,
} from './lib/api';

type ThemeMode = 'dark' | 'light';

interface AdminSession {
  token: string;
  admin: { id: number | null; email: string; role: string };
}

function isAdminUrlEntry(): boolean {
  const hash = window.location.hash.trim().toLowerCase();
  const pathname = window.location.pathname.trim().toLowerCase();
  return (
    hash === '#admin' ||
    hash === '#/admin' ||
    hash.startsWith('#admin?') ||
    hash.startsWith('#/admin/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}

function clearAdminUrlEntry(): void {
  const hash = window.location.hash.trim().toLowerCase();
  const pathname = window.location.pathname.trim().toLowerCase();
  if (hash.includes('admin') || pathname === '/admin' || pathname.startsWith('/admin/')) {
    const cleanPath = pathname === '/admin' || pathname.startsWith('/admin/') ? '/' : window.location.pathname || '/';
    window.history.replaceState(null, '', cleanPath + window.location.search);
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [adminModalOpen, setAdminModalOpen] = useState(() => isAdminUrlEntry());
  const [showSplash, setShowSplash] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);

  const [clientSession, setClientSession] = useState<ClientAuthPayload | null>(null);
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);

  const restoreClientSession = useCallback(async () => {
    try {
      const payload = await apiRequest<ClientAuthPayload>('/api/auth/session');
      setClientSession(payload);
      saveOfflineDashboardCache(payload);
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        const cached = loadOfflineDashboardCache<Omit<ClientAuthPayload, 'token'>>();
        if (cached?.data?.user) {
          setClientSession({ ...cached.data, token: '' });
        }
      }
    } finally {
      setSessionReady(true);
    }
  }, []);

  useEffect(() => {
    void restoreClientSession();
  }, [restoreClientSession]);

  useEffect(() => {
    const handleOnline = () => {
      if (clientSession && !clientSession.token) {
        void restoreClientSession();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [clientSession, restoreClientSession]);

  useEffect(() => {
    const syncAdminFromUrl = () => {
      if (isAdminUrlEntry()) {
        setAdminModalOpen(true);
      }
    };
    syncAdminFromUrl();
    window.addEventListener('hashchange', syncAdminFromUrl);
    window.addEventListener('popstate', syncAdminFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncAdminFromUrl);
      window.removeEventListener('popstate', syncAdminFromUrl);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleClientAuthenticated = (payload: ClientAuthPayload) => {
    saveOfflineDashboardCache(payload);
    setClientSession(payload);
  };

  const handleClientLogout = () => {
    if (clientSession) {
      void apiRequest('/api/auth/logout', { method: 'POST', token: clientSession.token || undefined }).catch(() => {});
    }
    clearOfflineDashboardCache();
    setClientSession(null);
  };

  const handleAdminLogout = () => {
    if (adminSession) {
      void apiRequest('/api/admin/logout', { method: 'POST', token: adminSession.token }).catch(() => {});
    }
    setAdminSession(null);
    setAdminModalOpen(false);
    clearAdminUrlEntry();
  };

  const handleCloseAdminModal = () => {
    setAdminModalOpen(false);
    clearAdminUrlEntry();
  };

  return (
    <>
      <AnimatePresence>
        {(showSplash || !sessionReady) && (
          <CurrencySplashLoader onComplete={() => setShowSplash(false)} />
        )}
      </AnimatePresence>

      {adminSession ? (
        <AdminPortal
          token={adminSession.token}
          admin={adminSession.admin}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={handleAdminLogout}
        />
      ) : (
        <>
          {clientSession ? (
            <ClientPortal
              token={clientSession.token}
              initialData={{
                user: clientSession.user,
                balances: clientSession.balances,
                transactions: clientSession.transactions,
                loadingRequests: clientSession.loadingRequests,
                withdrawalRequests: clientSession.withdrawalRequests,
                notifications: clientSession.notifications,
                feeSettings: clientSession.feeSettings,
                feePayments: clientSession.feePayments,
                chatMessages: clientSession.chatMessages,
                chatState: clientSession.chatState,
              }}
              theme={theme}
              onToggleTheme={toggleTheme}
              onLogout={handleClientLogout}
            />
          ) : (
            <LandingAuthPage
              theme={theme}
              onToggleTheme={toggleTheme}
              onClientAuthenticated={handleClientAuthenticated}
            />
          )}

          <AdminLoginModal
            open={adminModalOpen}
            onClose={handleCloseAdminModal}
            onAuthenticated={(token, admin) => {
              setAdminSession({ token, admin });
              setAdminModalOpen(false);
            }}
          />
        </>
      )}
    </>
  );
}
