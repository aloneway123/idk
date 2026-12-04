"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import type { User, WalletSummary } from "@/types";

interface SessionValue {
  user: User | null;
  wallet: WalletSummary | null;
  unread: number;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue>({
  user: null,
  wallet: null,
  unread: 0,
  loading: true,
  refresh: async () => {},
  signOut: async () => {},
});

export function SessionProvider({ children, initialUser }: { children: ReactNode; initialUser: User | null }) {
  const [user, setUser] = useState<User | null>(initialUser);
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(!initialUser);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ user: User | null; wallet: WalletSummary | null; unread: number }>("/api/auth/me");
      setUser(data.user);
      setWallet(data.wallet);
      setUnread(data.unread);
    } catch {
      setUser(null);
      setWallet(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setWallet(null);
      setUnread(0);
      window.location.href = "/";
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const value = useMemo(
    () => ({ user, wallet, unread, loading, refresh, signOut }),
    [user, wallet, unread, loading, refresh, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  return useContext(SessionContext);
}