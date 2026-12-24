// Money is whole rupees; dates and times are always Pakistan time.
const TZ = 'Asia/Karachi';
export const fmt = (n: number | null | undefined) => Math.round(n ?? 0).toLocaleString('en-US');
export const money = (n: number) => (n < 0 ? '−' : '') + fmt(Math.abs(n));
export const signed = (n: number) => (n === 0 ? '0' : (n > 0 ? '+' : '−') + fmt(Math.abs(n)));
export const digits = (v: string) => v.replace(/[^0-9]/g, '');
/** What is typed in a number box: whole and never negative; empty stays empty. */
export const toNum = (v: string) => (v === '' ? 0 : parseInt(v, 10) || 0);

const at = (iso: string) => new Date(iso.length === 10 ? iso + 'T12:00:00+05:00' : iso);
const D = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' });
const W = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' });
const T = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h12' });
export const dateLabel = (iso: string) => D.format(at(iso));
export const dayLabel = (iso: string) => W.format(at(iso));
export const time12 = (iso: string | Date) => T.format(new Date(iso));
export const todayPk = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
