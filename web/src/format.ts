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
