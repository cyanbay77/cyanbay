// Pakistan time helpers. All business dates are Pakistan calendar dates (YYYY-MM-DD).
export const PK_TZ = 'Asia/Karachi';

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: PK_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's date in Pakistan, as YYYY-MM-DD. */
export function todayPk(now: Date = new Date()): string {
  return ymd.format(now);
}

/** A YYYY-MM-DD string to the Date value Prisma expects for a DATE column. */
export function toDbDate(iso: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error('Invalid date: ' + iso);
  return new Date(iso + 'T00:00:00.000Z');
}

/** A DATE column value back to YYYY-MM-DD. */
export function fromDbDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export function isIsoDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
}
