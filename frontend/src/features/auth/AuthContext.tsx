import { createContext, useContext, useState, type ReactNode } from 'react';
import type { SessionUser } from '@/lib/types';
import * as authApi from './api';

interface AuthCtx {
  user: SessionUser | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(() => authApi.getStoredSession());

  const value: AuthCtx = {
    user,
    signIn: async (email, password) => {
      const u = await authApi.signIn(email, password);
      setUser(u);
    },
    signOut: () => {
      authApi.signOut();
      setUser(null);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
