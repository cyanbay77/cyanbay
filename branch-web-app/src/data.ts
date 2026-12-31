import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { fmt, todayPk } from './format';

export interface Product { id: string; name: string; group: 'refill' | 'sell'; price: number | null; stock: number | null }
export interface HomeData {
  date: string; branch: { id: string; name: string; hasMeter: boolean }; closed: boolean;
  cash: { balance: number; inTransit: number; inHand: number }; salesToday: number; toAccept: number; products: Product[];
}
/** One entry with what it did to the rep's cash. `edit` is set while the rep may still correct it. */
export interface Entry {
  id: string; ref: string; type: string; note: string | null; other: string; date: string; createdAt: string; amount: number | null; paid: number | null; move: number; balance: number; locked: boolean;
  edit: { customer: string | null; items: { productId: string; qty: number }[] | null; cash: number; bill?: number | null; amount: number | null; category: string | null; note: string | null } | null;
}
export interface Customer {
  id: string; number: string; name: string; idn: string | null; status: string; creditLimit: number; overpayLimit: number; waterBalance: number; bottles: number; depositDue: number;
  rates: Record<string, number>; depositRate: number; returnsWaiting: number; blocked: string | null;
}

/** Cash, today's sales, counter prices and stock: the header and most screens use it. */
export const useHome = () => useQuery({ queryKey: ['branch', 'home', todayPk()], queryFn: () => api<HomeData>('/branch/home'), refetchInterval: 30_000 });
export const getCustomer = (number: string) => api<Customer>('/branch/customers/' + encodeURIComponent(number));
export const useCustomer = (number: string | null) => useQuery({ queryKey: ['branch', 'customer', number], queryFn: () => getCustomer(number!), enabled: !!number });
/** Shown in the prototype's order. */
const ORDER = ['exp:fuel', 'exp:meals', 'exp:repairs', 'exp:utilities', 'exp:filters'];
const place = (code: string) => (ORDER.indexOf(code) + 1 || 99);
export const useCategories = () => useQuery({ queryKey: ['expense-categories'], queryFn: async () => (await api<{ code: string; name: string }[]>('/expense-categories')).sort((a, b) => place(a.code) - place(b.code)), staleTime: 600_000 });

/** After anything is saved, everything shown is loaded again. */
export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['branch'] });
}

/** Sent with every new entry, so pressing Post again after a lost connection never records it twice. */
export const newId = () => 'branch-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

const LABEL: Record<string, string> = {
  counterSale: 'Counter sale', bottleSale: 'Counter sale', payment: 'Payment received', rental: 'Rental deposit', bottlesBack: 'Bottles received back', refund: 'Cash given', expense: 'Expense', handover: 'Cash handover',
  stockHandover: 'Stock handover', shortage: 'Ledger adjustment', stockAdjust: 'Stock correction', stockPurchase: 'Stock purchase',
};
export const typeLabel = (t: string) => LABEL[t] ?? 'Entry';

const PRODUCT: Record<string, string> = { R19: '19L refill', R13: '13L refill', OPEN: 'Open water (litres)' };
const parts = (...x: (string | false | null | undefined)[]) => x.filter(Boolean).join(' · ');
/** One line saying what an entry was. */
export function describe(t: Pick<Entry, 'type' | 'note'> & Partial<Pick<Entry, 'paid' | 'amount' | 'move'>>, category?: string) {
  const note = (t.note ?? '').replace(/× (R19|R13|OPEN)\b/g, (_, p) => '× ' + PRODUCT[p]);
  switch (t.type) {
    case 'counterSale': case 'bottleSale': return parts('Counter sale', note, !!t.paid && `paid ${fmt(t.paid)} cash`);
    case 'payment': return 'Payment by cash';
    case 'expense': return parts('Expense', category, note);
    case 'rental': return parts('Rental deposit', note);
    case 'bottlesBack': return parts('Bottles received back', note.match(/^\d+ × 19L/)?.[0]);
    case 'refund': return 'Cash given from wallet';
    case 'handover': return parts(note.replace(/ accepted$/, ''), `PKR ${fmt(t.amount)} cash`, t.move! < 0 ? 'sent' : 'received');
    default: return parts(typeLabel(t.type), note);
  }
}
