import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { api, tokens } from './api';

export interface Me { kind: 'staff'; id: string; name: string; phone: string; role: 'OWNER' | 'ADMIN' | 'ACCOUNTANT' | 'BRANCH_REP' | 'RIDER'; branch: { id: string; name: string } | null }
interface AuthCtx { me: Me | null; loading: boolean; signIn: (access: string, refresh: string) => Promise<void>; signOut: () => Promise<void> }
const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const load = async () => {
    if (!tokens.refresh) { setMe(null); setLoading(false); return; }
    try { setMe(await api<Me>('/auth/me')); } catch { setMe(null); } finally { setLoading(false); }
  };
  useEffect(() => {
    load();
    const off = () => setMe(null);
    window.addEventListener('cb:signed-out', off);
    return () => window.removeEventListener('cb:signed-out', off);
  }, []);
  return (
    <Ctx.Provider value={{
      me, loading,
      signIn: async (a, r) => { tokens.set(a, r); await load(); },
      signOut: async () => { try { await api('/auth/logout', { method: 'POST', body: { refreshToken: tokens.refresh } }); } catch { /* ignore */ } tokens.clear(); setMe(null); },
    }}>{children}</Ctx.Provider>
  );
}
