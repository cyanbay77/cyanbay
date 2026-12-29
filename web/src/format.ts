const n = new Intl.NumberFormat('en-US');
export const pkr = (v: number | null | undefined) => 'PKR ' + n.format(Math.abs(Math.round(v ?? 0)));
export const signed = (v: number) => (v < 0 ? '−' : '') + n.format(Math.abs(v));
export const waterText = (b: number) => (b > 0 ? 'Owes ' + pkr(b) : b < 0 ? 'Advance ' + pkr(b) : 'Settled');
export const depositText = (d: number) => (d > 0 ? 'Due ' + pkr(d) : d < 0 ? 'Refundable ' + pkr(d) : 'Settled');
const dFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric' });
const tFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit', hour12: true });
/** Dates and times are always shown in Pakistan time. */
export const dateLabel = (iso?: string | null) => (iso ? dFmt.format(new Date(iso.length === 10 ? iso + 'T12:00:00+05:00' : iso)) : '');
export const timeLabel = (iso?: string | null) => (iso ? tFmt.format(new Date(iso)) : '');
export const todayPk = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
export const custLabel = (c?: { name: string; number: string; phone?: string | null } | null) => (c ? `${c.name} · ${c.number}${c.phone ? ' · ' + c.phone : ''}` : '');
export const roleName: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Admin', ACCOUNTANT: 'Accountant', BRANCH_REP: 'Branch rep', RIDER: 'Rider' };

export const num = (v: number | null | undefined) => n.format(Math.round(v ?? 0));
/** Accounting style: brackets for negatives. */
export const amount = (v: number) => (v < 0 ? '(' + n.format(-v) + ')' : n.format(v));
export const addDays = (d: string, k: number) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
export const thisMonth = () => todayPk().slice(0, 7);
export const prevMonth = (m: string, k = 1) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 - k, 1)).toISOString().slice(0, 7); };
export const lastDay = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
export const monthLabel = (m: string) => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export const dayLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** What an entry is called on screen. */
const TX: Record<string, string> = {
  sale: 'Delivery', counterSale: 'Branch sale', bottleSale: 'Bottles sold', noqrSale: 'No-QR sale', noqrAllocation: 'No-QR sale allocated', payment: 'Payment', empties: 'Empties back', rental: 'Bottles rented out', bottlesBack: 'Bottles returned', refund: 'Deposit given back',
  expense: 'Expense', handover: 'Cash handover', stockHandover: 'Stock handover', stockPurchase: 'Stock bought', stockAdjust: 'Stock count corrected', transfer: 'Transfer', balMove: 'Balance move', storeSale: 'Store order', shortage: 'Count difference', adjust: 'Ledger adjustment', journal: 'Journal entry',
};
export const txLabel = (type: string) => TX[type] ?? type;
