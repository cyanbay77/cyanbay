import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { todayPk } from '../format';

const n = new Intl.NumberFormat('en-US');
export const num = (v: number) => n.format(Math.abs(Math.round(v)));
/** 03264906409 → 0326 4906409 */
export const phoneText = (p?: string | null) => (p ? p.replace(/^(\d{4})(\d{7})$/, '$1 $2') : '');
/** "Tue, 22 Dec" in Pakistan time; takes a date (2026-12-22). */
export const dayText = (date: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(date + 'T12:00:00+05:00')).replace(/^(\w{3}),? /, '$1, ');
export const addDays = (iso: string, d: number) => new Date(Date.parse(iso + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
/** Sent with every new entry, so tapping Save again after a lost connection never records it twice. */
export const newId = () => 'web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

export interface Product { id: string; name: string; group: 'refill' | 'sell'; price: number | null; stock: number | null }
export interface Home {
  date: string; branch: { id: string; name: string; hasMeter: boolean }; closed: boolean; cash: { balance: number; inTransit: number; inHand: number };
  salesToday: number; toAccept: number; location: string | null; products: Product[];
}
/** One entry with what it did to the rep's cash. `edit` is set while the rep may still correct it. */
export interface Entry {
  id: string; ref: string; type: string; note: string | null; other: string; date: string; createdAt: string; amount: number | null; paid: number | null; move: number; balance: number; locked: boolean; edited: boolean;
  edit: { customer: string | null; items: { productId: string; qty: number }[] | null; cash: number; bill?: number | null; amount: number | null; category: string | null; note: string | null } | null;
}

/** Branch, cash, counter prices and stock. Everything on the home screen, used by most others too. */
export const useHome = () => useQuery({ queryKey: ['branch', 'home', todayPk()], queryFn: () => api<Home>('/branch/home'), refetchInterval: 30_000 });
/** A customer with his balances and what he pays at this branch. */
export const useCustomer = (number: string | null) => useQuery({ queryKey: ['branch', 'customer', number], queryFn: () => api(`/branch/customers/${encodeURIComponent(number!)}`), enabled: !!number });

/** After anything is saved, everything shown is loaded again. */
export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['branch'] });
}

/** "3 × R19, 20 × OPEN" → "3 × 19L, 20 L open water" */
export const itemsText = (note?: string | null) => (note ?? '').replace(/(\d+) × OPEN/g, '$1 L open water').replace(/× R(\d+)/g, '× $1L');
