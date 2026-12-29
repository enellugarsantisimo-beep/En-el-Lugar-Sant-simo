import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type {
  UserOrder,
  UserOneTimeDonation,
  UserActivity,
  UserActivityType,
} from '../types';
import type {
  DonorUser,
  DonorSubscription,
} from '../components/donate/DonorProfileSection';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export interface AccountSnapshot {
  subscriptions?: DonorSubscription[];
  orders?: UserOrder[];
  donations?: UserOneTimeDonation[];
  activities?: UserActivity[];
}

export interface LogActivityPayload {
  activityType: UserActivityType;
  title: string;
  detail?: string;
  category?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  isConfidential?: boolean;
}

export interface ReplacingSubscription {
  paymentSourceId: string;
  donationType: string;
  amountCOP: number;
  frequency: string;
  maskedLabel: string;
}

interface AuthContextValue {
  sessionToken: string | null;
  user: DonorUser | null;
  isAuthenticated: boolean;
  subscriptions: DonorSubscription[];
  orders: UserOrder[];
  donations: UserOneTimeDonation[];
  activities: UserActivity[];
  dbConfigured: boolean | null;
  pendingResetToken: string | null;
  clearPendingResetToken: () => void;
  replacingSubscription: ReplacingSubscription | null;
  setReplacingSubscription: (sub: ReplacingSubscription | null) => void;
  setAuthSession: (
    token: string | null,
    user: DonorUser | null,
    snapshot?: AccountSnapshot
  ) => void;
  clearAuthSession: () => void;
  setSubscriptions: (subs: DonorSubscription[]) => void;
  refreshAccount: (overrideToken?: string | null) => Promise<void>;
  logActivity: (payload: LogActivityPayload) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractResetTokenFromUrl(): string | null {
  try {
    const searchToken = new URLSearchParams(window.location.search).get('resetToken');
    if (searchToken && /^[a-f0-9]{64}$/i.test(searchToken.trim())) {
      return searchToken.trim().toLowerCase();
    }
    const hashQueryIndex = window.location.hash.indexOf('?');
    if (hashQueryIndex >= 0) {
      const hashToken = new URLSearchParams(
        window.location.hash.slice(hashQueryIndex + 1)
      ).get('resetToken');
      if (hashToken && /^[a-f0-9]{64}$/i.test(hashToken.trim())) {
        return hashToken.trim().toLowerCase();
      }
    }
  } catch {
    // Ignore malformed URL
  }
  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Security rule: keep sessionToken strictly in React memory (never localStorage/sessionStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [user, setUser] = useState<DonorUser | null>(null);
  const [subscriptions, setSubscriptions] = useState<DonorSubscription[]>([]);
  const [orders, setOrders] = useState<UserOrder[]>([]);
  const [donations, setDonations] = useState<UserOneTimeDonation[]>([]);
  const [activities, setActivities] = useState<UserActivity[]>([]);
  const [dbConfigured, setDbConfigured] = useState<boolean | null>(null);
  const [pendingResetToken, setPendingResetToken] = useState<string | null>(() =>
    extractResetTokenFromUrl()
  );
  const [replacingSubscription, setReplacingSubscription] = useState<ReplacingSubscription | null>(null);

  // Check backend DB availability once on mount
  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/wompi/status`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.dbConfigured === 'boolean') {
          setDbConfigured(data.dbConfigured);
        }
      })
      .catch(() => {
        // Leave null if unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  // Watch hash changes in case a password recovery link is opened in-app
  useEffect(() => {
    const onHash = () => {
      const token = extractResetTokenFromUrl();
      if (token) setPendingResetToken(token);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const clearPendingResetToken = useCallback(() => {
    setPendingResetToken(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('resetToken');
      const [hashPath, hashQuery] = url.hash.split('?');
      if (hashQuery) {
        const params = new URLSearchParams(hashQuery);
        params.delete('resetToken');
        const nextQuery = params.toString();
        url.hash = nextQuery ? `${hashPath}?${nextQuery}` : hashPath;
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history error
    }
  }, []);

  const clearAuthSession = useCallback(() => {
    setSessionToken(null);
    setUser(null);
    setSubscriptions([]);
    setOrders([]);
    setDonations([]);
    setActivities([]);
    setReplacingSubscription(null);
  }, []);

  const setAuthSession = useCallback(
    (
      token: string | null,
      nextUser: DonorUser | null,
      snapshot?: AccountSnapshot
    ) => {
      if (!token || !nextUser) {
        clearAuthSession();
        return;
      }
      setSessionToken(token);
      setUser(nextUser);
      if (snapshot) {
        if (Array.isArray(snapshot.subscriptions)) setSubscriptions(snapshot.subscriptions);
        if (Array.isArray(snapshot.orders)) setOrders(snapshot.orders);
        if (Array.isArray(snapshot.donations)) setDonations(snapshot.donations);
        if (Array.isArray(snapshot.activities)) setActivities(snapshot.activities);
      }
    },
    [clearAuthSession]
  );

  const refreshAccount = useCallback(
    async (overrideToken?: string | null) => {
      const activeToken = overrideToken ?? sessionToken;
      if (!activeToken) return;
      try {
        const res = await fetch(`${API_BASE}/api/donor-auth/me`, {
          headers: { Authorization: `Bearer ${activeToken}` },
          cache: 'no-store',
        });
        if (res.status === 401) {
          clearAuthSession();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.user) {
          setUser(data.user as DonorUser);
          setSubscriptions((data.subscriptions || []) as DonorSubscription[]);
          setOrders((data.orders || []) as UserOrder[]);
          setDonations((data.donations || []) as UserOneTimeDonation[]);
          setActivities((data.activities || []) as UserActivity[]);
        }
      } catch {
        // Keep current in-memory state if offline
      }
    },
    [sessionToken, clearAuthSession]
  );

  const logActivity = useCallback(
    async (payload: LogActivityPayload): Promise<boolean> => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sessionToken) {
          headers.Authorization = `Bearer ${sessionToken}`;
        }
        const res = await fetch(`${API_BASE}/api/account/activities`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.persisted) {
          if (sessionToken) {
            void refreshAccount(sessionToken);
          }
          return true;
        }
      } catch {
        // Non-blocking: WhatsApp / Email flow still completes
      }
      return false;
    },
    [sessionToken, refreshAccount]
  );

  return (
    <AuthContext.Provider
      value={{
        sessionToken,
        user,
        isAuthenticated: Boolean(sessionToken && user),
        subscriptions,
        orders,
        donations,
        activities,
        dbConfigured,
        pendingResetToken,
        clearPendingResetToken,
        replacingSubscription,
        setReplacingSubscription,
        setAuthSession,
        clearAuthSession,
        setSubscriptions,
        refreshAccount,
        logActivity,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
