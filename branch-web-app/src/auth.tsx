import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, post, tokens } from './api';

export interface Me { id: string; name: string; phone: string; role: string; branch: { id: string; name: string } | null }
type State = { me: Me | null; status: 'loading' | 'in' | 'out' | 'offline' };
interface AuthCtx extends State { signIn: (login: any) => Promise<void>; signOut: () => Promise<void>; retry: () => void }
const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [s, set] = useState<State>({ me: null, status: tokens.refresh ? 'loading' : 'out' });
  const out = () => { tokens.clear(); qc.clear(); set({ me: null, status: 'out' }); };
  const load = async () => {
    if (!tokens.refresh) return out();
    try { set({ me: await api<Me>('/auth/me'), status: 'in' }); }
    catch (e) { if (e instanceof ApiError && e.status === 401) out(); else set({ me: null, status: 'offline' }); } // a lost connection keeps him signed in
  };
  useEffect(() => {
    load();
    window.addEventListener('cb:signed-out', out);
    return () => window.removeEventListener('cb:signed-out', out);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Only a branch rep with a branch gets in; anyone else is signed out again straight away. */
  const signIn = async (d: any) => {
    const refuse = d.user.role !== 'BRANCH_REP' ? 'Only branch reps sign in here.' : !d.user.branchId || d.user.branchId === 'MB' ? 'No branch is set for this rep. Ask the owner.' : '';
    if (refuse) { await post('/auth/logout', { refreshToken: d.refreshToken }).catch(() => {}); throw new Error(refuse); }
    tokens.set(d.accessToken, d.refreshToken);
    await load();
  };
  const signOut = async () => {
    await post('/branch/location', { status: 'OFF' }).catch(() => {});
    await post('/auth/logout', { refreshToken: tokens.refresh }).catch(() => {});
    out();
  };
  return <Ctx.Provider value={{ ...s, signIn, signOut, retry: load }}>{children}</Ctx.Provider>;
}
