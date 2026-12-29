import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor, canViewAll } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { BottlesService } from '../bottles/bottles.service';
import { DeliveriesService } from '../deliveries/deliveries.service';

/** One sold line (a delivery, counter sale or no-QR sale), flattened for the reports. */
export interface Sold {
  date: string; branchId: string | null; areaId: string | null; customerId: string | null; channel: Channel;
  r19: number; r13: number; openL: number; litres: number; offday: number; revenue: number;
  parts: { productId: string; qty: number; litres: number; sales: number }[]; // per product; an off-day charge is counted with the 19L bottles
}
type Channel = 'Delivery' | 'Off-day delivery' | 'Counter' | 'No-QR';
const CHANNELS: Channel[] = ['Delivery', 'Off-day delivery', 'Counter', 'No-QR'];
type Figures = Pick<Sold, 'r19' | 'r13' | 'openL' | 'litres' | 'offday' | 'revenue'>;
const zero = (): Figures => ({ r19: 0, r13: 0, openL: 0, litres: 0, offday: 0, revenue: 0 });
const add = (t: Figures, s: Figures) => { t.r19 += s.r19; t.r13 += s.r13; t.openL += s.openL; t.litres += s.litres; t.offday += s.offday; t.revenue += s.revenue; return t; };

export const SEGMENT_DEFAULTS = { newDays: 30, slippingDays: 21, lostDays: 60, heavyPerMonth: 12, regularPerMonth: 4, dropPct: 50 };
export type SegmentSettings = typeof SEGMENT_DEFAULTS;
export const SEGMENTS = ['New', 'Heavy', 'Regular', 'Occasional', 'Slipping', 'Lost'] as const;

export const ym = (d: string) => d.slice(0, 7);
export const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const isMonth = (m?: string): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
export function range(from?: string, to?: string) {
  const t = to && isIsoDate(to) ? to : todayPk();
  const f = from && isIsoDate(from) ? from : t.slice(0, 8) + '01';
  if (f > t) throw new BadRequestException('The start date is after the end date.');
  if (daysBetween(f, t) > 800) throw new BadRequestException('Pick a period of two years or less.');
  return { from: f, to: t };
}

/**
 * Reports and month-end. Everything is read from posted entries by posting date (Pakistan dates).
 * The owner and the admin see every branch.
 */
@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private bottles: BottlesService, private deliveries: DeliveriesService) {}

  /** What a report covers: everything for the owner and the admin. */
  async scope(a: Actor) {
    const all = canViewAll(a);
    const branches = await this.prisma.branch.findMany({ orderBy: [{ isMaster: 'desc' }, { name: 'asc' }] });
    const visible = branches.filter((b) => all || !b.isMaster);
    return { all, branches: visible, ids: new Set(visible.map((b) => b.id)) };
  }

  // ------------------------------------------------------------------ sold lines

  async sold(from: string, to: string): Promise<Sold[]> {
    const txs = await this.prisma.transaction.findMany({
      where: { status: 'POSTED', type: { in: ['sale', 'counterSale', 'noqrSale'] }, postingDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      select: { id: true, type: true, postingDate: true, branchId: true, createdById: true, customerId: true, data: true },
    });
    const allocations = await this.prisma.transaction.findMany({ where: { type: 'noqrAllocation', status: 'POSTED' }, select: { data: true, customerId: true } });
    const allocBy = new Map(allocations.map((t: any) => [t.data?.from, t]));
    const products = await this.prisma.product.findMany();
    const litres = new Map(products.map((p) => [p.id, Number(p.litres ?? 0)]));
    const customers = await this.prisma.customer.findMany({ select: { id: true, areaId: true, area: { select: { branchId: true } } } });
    const custArea = new Map(customers.map((c) => [c.id, { areaId: c.areaId, branchId: c.area?.branchId ?? null }]));
    const users = await this.prisma.user.findMany({ select: { id: true, branchId: true } });
    const userBranch = new Map(users.map((u) => [u.id, u.branchId]));
    const areas = await this.prisma.serviceArea.findMany({ select: { id: true, riderId: true, branchId: true } });
    const riderArea = new Map(areas.filter((x) => x.riderId).map((x) => [x.riderId!, x]));

    return txs.map((t: any) => {
      const d = t.data || {};
      const alloc: any = t.type === 'noqrSale' ? allocBy.get(t.id) : null;
      const customerId = t.customerId ?? alloc?.customerId ?? null;
      const ca = customerId ? custArea.get(customerId) : null;
      const ra = t.createdById ? riderArea.get(t.createdById) : null;
      const branchId = t.branchId ?? ca?.branchId ?? (t.createdById ? userBranch.get(t.createdById) : null) ?? ra?.branchId ?? null;
      const channel: Channel = t.type === 'counterSale' ? 'Counter' : t.type === 'noqrSale' ? 'No-QR' : d.offDayBookingId ? 'Off-day delivery' : 'Delivery';
      const s: Sold = { date: fromDbDate(t.postingDate)!, branchId, areaId: ca?.areaId ?? ra?.id ?? null, customerId, channel, ...zero(), parts: [] };
      for (const i of (d.items || []) as { productId: string; qty: number; rate?: number }[]) {
        const q = Number(i.qty) || 0;
        if (i.productId === 'R19') s.r19 += q;
        else if (i.productId === 'R13') s.r13 += q;
        else if (i.productId === 'OPEN') s.openL += q;
        if (i.productId === 'OFF') s.offday += q * (i.rate ?? 0);
        s.litres += q * (litres.get(i.productId) ?? 0);
        if (i.rate != null) s.revenue += q * i.rate;
        const l = q * (litres.get(i.productId) ?? 0), part = i.productId === 'OFF' ? s.parts.find((p) => p.productId === 'R19') : null;
        if (part) part.sales += q * (i.rate ?? 0); else s.parts.push({ productId: i.productId, qty: q, litres: l, sales: q * (i.rate ?? 0) });
      }
      if (t.type === 'noqrSale' && alloc) { // priced when allocated to a customer
        s.revenue = Number(alloc.data?.bill ?? 0);
        let left = s.revenue;
        s.parts.forEach((p, i) => { p.sales = i === s.parts.length - 1 ? left : Math.round((s.revenue * p.litres) / (s.litres || 1)); left -= p.sales; });
      }
      return s;
    });
  }

  // ------------------------------------------------------------------ water sold + meter

  async water(a: Actor, q: { from?: string; to?: string; group?: string; branch?: string }) {
    const { from, to } = range(q.from, q.to);
    const sc = await this.scope(a);
    if (q.branch && !sc.ids.has(q.branch)) throw new ForbiddenException();
    const group = q.group === 'month' ? 'month' : 'day';
    const rows = (await this.sold(from, to)).filter((s) => s.branchId == null ? sc.all : sc.ids.has(s.branchId)).filter((s) => !q.branch || s.branchId === q.branch);
    const byPeriod = new Map<string, Figures>();
    const byChannel = new Map<Channel, Figures>(CHANNELS.map((c) => [c, zero()]));
    const byBranch = new Map<string, Figures>(sc.branches.map((b) => [b.id, zero()]));
    const total = zero();
    for (const s of rows) {
      const k = group === 'month' ? ym(s.date) : s.date;
      add(byPeriod.get(k) ?? byPeriod.set(k, zero()).get(k)!, s);
      add(byChannel.get(s.channel)!, s);
      if (s.branchId && byBranch.has(s.branchId)) add(byBranch.get(s.branchId)!, s);
      add(total, s);
    }
    return {
      from, to, group, total,
      periods: [...byPeriod.entries()].sort((x, y) => y[0].localeCompare(x[0])).map(([period, f]) => ({ period, ...f })),
      channels: [...byChannel.entries()].map(([channel, f]) => ({ channel, ...f })),
      branches: sc.branches.filter((b) => !q.branch || b.id === q.branch).map((b) => ({ branchId: b.id, branch: b.name, ...byBranch.get(b.id)! })),
      meter: await this.meterCheck(sc, from, to, q.branch),
    };
  }

  /** Meter check (information only): litres on the meter between two readings vs litres sold at that branch. */
  private async meterCheck(sc: Awaited<ReturnType<ReportsService['scope']>>, from: string, to: string, branch?: string) {
    const out: any[] = [];
    for (const b of sc.branches.filter((x) => x.hasMeter && (!branch || x.id === branch))) {
      const readings = await this.prisma.meterReading.findMany({ where: { branchId: b.id, date: { lte: toDbDate(to) } }, orderBy: { date: 'asc' } });
      const pairs = readings.map((r, i) => [readings[i - 1], r] as const).filter(([p, r]) => p && fromDbDate(r.date)! >= from);
      if (!pairs.length) continue;
      const sold = (await this.sold(addDays(fromDbDate(pairs[0][0]!.date)!, 1), to)).filter((s) => s.branchId === b.id);
      for (const [p, r] of pairs) {
        const pd = fromDbDate(p!.date)!, rd = fromDbDate(r.date)!;
        const metered = r.reading - p!.reading;
        const litres = sold.filter((s) => s.date > pd && s.date <= rd).reduce((t, s) => t + s.litres, 0);
        const diff = metered - litres;
        const pct = metered ? Math.round((diff / metered) * 1000) / 10 : 0;
        out.push({ branchId: b.id, branch: b.name, from: pd, to: rd, startReading: p!.reading, endReading: r.reading, metered, sold: litres, diff, pct, allowedPct: Number(b.meterLossPct), flagged: Math.abs(pct) > Number(b.meterLossPct) });
      }
    }
    return out.reverse();
  }

  /** Water sold at a branch between two dates (counter and deliveries), in litres. */
  async litresAt(branchId: string, from: string, to: string) {
    return from > to ? 0 : (await this.sold(from, to)).filter((s) => s.branchId === branchId).reduce((t, s) => t + s.litres, 0);
  }

  /**
   * The meter on one day at a branch: where it stood in the morning (the last reading, plus what was sold on days without one),
   * what was sold that day, and the accepted difference (the branch's percentage of the litres sold).
   */
  async meterDay(b: { id: string; meterStart: number; meterLossPct: unknown; openedOn: Date | null }, date: string) {
    const last = await this.prisma.meterReading.findFirst({ where: { branchId: b.id, date: { lt: toDbDate(date) } }, orderBy: { date: 'desc' } });
    const saved = await this.prisma.meterReading.findUnique({ where: { branchId_date: { branchId: b.id, date: toDbDate(date) } } });
    const since = last ? addDays(fromDbDate(last.date)!, 1) : fromDbDate(b.openedOn) ?? addDays(date, -365);
    const lowest = last?.reading ?? b.meterStart, open = lowest + Math.round(await this.litresAt(b.id, since, addDays(date, -1)));
    const sold = Math.round(await this.litresAt(b.id, date, date)), pct = Number(b.meterLossPct);
    return { last: last ? { date: fromDbDate(last.date), reading: last.reading } : null, lowest, open, sold, pct, allowed: Math.round((sold * pct) / 100), saved: saved?.reading ?? null, note: saved?.note ?? null };
  }

  async meterReadings(a: Actor, branch?: string) {
    const sc = await this.scope(a);
    const ids = a.role === 'BRANCH_REP' ? [a.branchId ?? ''] : [...sc.ids].filter((x) => !branch || x === branch);
    const rows = await this.prisma.meterReading.findMany({ where: { branchId: { in: ids } }, orderBy: [{ date: 'desc' }], take: 120, include: { branch: true } });
    return rows.map((r) => ({ id: r.id, branchId: r.branchId, branch: r.branch.name, date: fromDbDate(r.date), reading: r.reading, note: r.note, by: r.by, createdAt: r.createdAt }));
  }

  /** Branch rep: own branch, today only. Admin: any branch except Master. Owner: any branch and date. */
  async addMeterReading(a: Actor, d: { branchId: string; date?: string; reading: number; note?: string }) {
    const date = d.date && isIsoDate(d.date) ? d.date : todayPk();
    if (date > todayPk()) throw new BadRequestException('A reading cannot be for a future date.');
    const branch = await this.prisma.branch.findUnique({ where: { id: d.branchId } });
    if (!branch) throw new BadRequestException('Branch not found.');
    if (!branch.hasMeter) throw new BadRequestException('This branch has no meter.');
    if (a.role === 'BRANCH_REP' && (a.branchId !== branch.id || date !== todayPk())) throw new ForbiddenException('You can enter today\'s reading for your own branch only.');
    if (a.role === 'ADMIN' && branch.isMaster) throw new ForbiddenException();
    if (!Number.isInteger(d.reading) || d.reading < 0) throw new BadRequestException('Enter the meter reading in whole litres.');
    const before = await this.prisma.meterReading.findFirst({ where: { branchId: branch.id, date: { lt: toDbDate(date) } }, orderBy: { date: 'desc' } });
    const after = await this.prisma.meterReading.findFirst({ where: { branchId: branch.id, date: { gt: toDbDate(date) } }, orderBy: { date: 'asc' } });
    const floor = before?.reading ?? branch.meterStart;
    if (d.reading < floor) throw new BadRequestException(`The reading cannot be lower than the previous one (${floor.toLocaleString('en-US')} L).`);
    if (after && d.reading > after.reading) throw new BadRequestException(`The reading cannot be higher than the next one (${after.reading.toLocaleString('en-US')} L).`);
    const row = await this.prisma.meterReading.upsert({
      where: { branchId_date: { branchId: branch.id, date: toDbDate(date) } },
      update: { reading: d.reading, note: d.note?.trim() || null, byId: a.id, by: a.name },
      create: { branchId: branch.id, date: toDbDate(date), reading: d.reading, note: d.note?.trim() || null, byId: a.id, by: a.name },
    });
    await this.audit.log(a, 'Meter reading', `${branch.name} · ${date}`, null, { reading: d.reading });
    return { id: row.id, date, reading: row.reading };
  }

  // ------------------------------------------------------------------ P&L and cash flow (owner)

  async pnl(from: string, to: string) {
    if (!isMonth(from) || !isMonth(to) || from > to) throw new BadRequestException('Pick a start and end month.');
    const months = monthsBetween(from, to);
    if (months.length > 24) throw new BadRequestException('Pick 24 months or fewer.');
    const rows = await this.prisma.$queryRawUnsafe<{ code: string; name: string; type: string; m: string; amt: bigint }[]>(
      `SELECT a.code, a.name, a.type::text AS type, to_char(l.posting_date, 'YYYY-MM') AS m, SUM(l.credit - l.debit)::bigint AS amt
         FROM transaction_lines l JOIN accounts a ON a.id = l.account_id JOIN transactions t ON t.id = l.transaction_id
        WHERE t.status = 'POSTED' AND a.type IN ('REVENUE', 'EXPENSE') AND l.posting_date BETWEEN $1::date AND $2::date
        GROUP BY a.code, a.name, a.type, m`, from + '-01', monthEnd(to));
    const accounts = await this.prisma.account.findMany({ where: { type: { in: ['REVENUE', 'EXPENSE'] } }, orderBy: { code: 'asc' } });
    const build = (type: 'REVENUE' | 'EXPENSE') => accounts.filter((x) => x.type === type).map((acc) => {
      const values = months.map((m) => { const r = rows.find((x) => x.code === acc.code && x.m === m); const v = Number(r?.amt ?? 0); return type === 'REVENUE' ? v : -v; });
      return { code: acc.code, name: acc.name, values, total: values.reduce((s, v) => s + v, 0) };
    }).filter((r) => r.values.some((v) => v !== 0) || ['rev:bottles', 'rev:open'].includes(r.code));
    const revenue = build('REVENUE'), expenses = build('EXPENSE');
    const sum = (rs: { values: number[] }[]) => months.map((_, i) => rs.reduce((s, r) => s + r.values[i], 0));
    const tr = sum(revenue), te = sum(expenses);
    const net = months.map((_, i) => tr[i] - te[i]);
    return { months, revenue, expenses, totals: { revenue: tr, expenses: te, net, revenueTotal: tr.reduce((s, v) => s + v, 0), expensesTotal: te.reduce((s, v) => s + v, 0), netTotal: net.reduce((s, v) => s + v, 0) } };
  }

  /** Cash flow for 12 months ending `to`: all cash (with people and branches), JazzCash and bank. Transfers between them cancel out. */
  async cashflow(to?: string) {
    const end = isMonth(to) ? to : ym(todayPk());
    const [y, m] = end.split('-').map(Number);
    const start = `${m === 12 ? y : y - 1}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
    const months = monthsBetween(start, end);
    const cashAcc = await this.prisma.account.findMany({ where: { OR: [{ code: { startsWith: 'cash:' } }, { code: { startsWith: 'branch-cash:' } }, { code: { in: ['jazz', 'bank'] } }] } });
    const ids = new Set(cashAcc.map((x) => x.id));
    const idList = [...ids];
    const opening = idList.length ? Number((await this.prisma.$queryRawUnsafe<{ v: bigint }[]>(
      `SELECT COALESCE(SUM(l.debit - l.credit), 0)::bigint AS v FROM transaction_lines l JOIN transactions t ON t.id = l.transaction_id
        WHERE t.status = 'POSTED' AND l.account_id = ANY($1::uuid[]) AND l.posting_date < $2::date`, idList, start + '-01'))[0].v) : 0;
    const lines = idList.length ? await this.prisma.$queryRawUnsafe<{ tid: string; m: string; aid: string; code: string; name: string; debit: number; credit: number }[]>(
      `SELECT l.transaction_id AS tid, to_char(l.posting_date, 'YYYY-MM') AS m, a.id AS aid, a.code, a.name, l.debit, l.credit
         FROM transaction_lines l JOIN accounts a ON a.id = l.account_id JOIN transactions t ON t.id = l.transaction_id
        WHERE t.status = 'POSTED' AND l.transaction_id IN (
          SELECT DISTINCT transaction_id FROM transaction_lines WHERE account_id = ANY($1::uuid[]) AND posting_date BETWEEN $2::date AND $3::date)`,
      idList, start + '-01', monthEnd(end)) : [];
    const byTx = new Map<string, typeof lines>();
    for (const l of lines) (byTx.get(l.tid) ?? byTx.set(l.tid, []).get(l.tid)!).push(l);
    const cat = (code: string, name: string): { section: string; label: string } => {
      if (code.startsWith('ar:')) return { section: 'Money in', label: 'Customer payments: water bills' };
      if (code.startsWith('dep:')) return { section: 'Money in', label: 'Customer payments: deposits (less refunds)' };
      if (code === 'noqr') return { section: 'Money in', label: 'No-QR sales' };
      if (code === 'rev:other') return { section: 'Money in', label: 'Other income' };
      if (code.startsWith('rev:')) return { section: 'Money in', label: 'Walk-in sales: ' + name.replace(/^Water sales: /, '') };
      if (code.startsWith('exp:')) return { section: 'Money out', label: name };
      if (code === 'equity') return { section: 'Owner', label: 'Owner money in (out)' };
      return { section: 'Other', label: name };
    };
    const table = new Map<string, { section: string; label: string; values: number[] }>();
    for (const [, ls] of byTx) {
      const mi = months.indexOf(ls[0].m);
      if (mi < 0) continue;
      const delta = ls.filter((l) => ids.has(l.aid)).reduce((s, l) => s + l.debit - l.credit, 0);
      if (!delta) continue;
      // Cash in is credited somewhere (cash out debited somewhere): use those lines, customer accounts first
      // (a delivery bills the customer and takes cash in one entry: the cash is the customer's payment, not the sale).
      const side = ls.filter((l) => !ids.has(l.aid) && (delta > 0 ? l.credit : l.debit) > 0);
      const cust = side.filter((l) => l.code.startsWith('ar:') || l.code.startsWith('dep:'));
      const per = new Map<string, { code: string; name: string; amt: number }>();
      for (const l of cust.length ? cust : side) { const e = per.get(l.code) ?? per.set(l.code, { code: l.code, name: l.name, amt: 0 }).get(l.code)!; e.amt += delta > 0 ? l.credit : l.debit; }
      const others = [...per.values()];
      const total = others.reduce((s, l) => s + l.amt, 0);
      if (!others.length || !total) { const k = 'Other|Other'; (table.get(k) ?? table.set(k, { section: 'Other', label: 'Other', values: months.map(() => 0) }).get(k)!).values[mi] += delta; continue; }
      let left = delta;
      others.forEach((l, i) => {
        const share = i === others.length - 1 ? left : Math.round((delta * l.amt) / total);
        left -= share;
        const c = cat(l.code, l.name);
        const k = c.section + '|' + c.label;
        (table.get(k) ?? table.set(k, { ...c, values: months.map(() => 0) }).get(k)!).values[mi] += share;
      });
    }
    const order = ['Money in', 'Money out', 'Owner', 'Other'];
    const rows = [...table.values()].map((r) => ({ ...r, total: r.values.reduce((s, v) => s + v, 0) })).sort((p, q) => order.indexOf(p.section) - order.indexOf(q.section) || (p.section === 'Money out' ? p.total - q.total : q.total - p.total));
    const net = months.map((_, i) => rows.reduce((s, r) => s + r.values[i], 0));
    const open: number[] = [], close: number[] = [];
    let run = opening;
    months.forEach((_, i) => { open.push(run); run += net[i]; close.push(run); });
    return { months, rows, opening: open, net, closing: close };
  }

  // ------------------------------------------------------------------ customers

  /** Water balance, deposit and bottles for every customer (used by balances, areas and segments). */
  async customerFigures(customerIds?: string[]) {
    const bal = await this.prisma.$queryRawUnsafe<{ customer_id: string; code: string; balance: bigint }[]>(
      `SELECT a.customer_id, a.code, b.balance FROM account_balances b JOIN accounts a ON a.id = b.account_id WHERE a.customer_id IS NOT NULL`);
    const bottles = await this.prisma.$queryRawUnsafe<{ customer_id: string; n: bigint }[]>(
      `SELECT customer_id, SUM(CASE WHEN status = 'POSTED' THEN CASE WHEN approved_qty IS NOT NULL THEN -ABS(approved_qty) ELSE qty END ELSE 0 END)::bigint AS n
         FROM bottle_moves GROUP BY customer_id`);
    const out = new Map<string, { water: number; depositPaid: number; bottles: number; depositNeeded: number; depositDue: number }>();
    const get = (id: string) => out.get(id) ?? out.set(id, { water: 0, depositPaid: 0, bottles: 0, depositNeeded: 0, depositDue: 0 }).get(id)!;
    for (const r of bal) { const f = get(r.customer_id); if (r.code.startsWith('ar:')) f.water = Number(r.balance); else if (r.code.startsWith('dep:')) f.depositPaid = -Number(r.balance); }
    for (const r of bottles) get(r.customer_id).bottles = Number(r.n);
    const walked = await this.bottles.walkAll(customerIds);
    for (const [id, f] of out) { f.depositNeeded = walked.get(id)?.needed ?? 0; f.depositDue = f.depositNeeded - f.depositPaid; }
    return out;
  }

  async visibleCustomers(a: Actor, areaId?: string) {
    const sc = await this.scope(a);
    const cs = await this.prisma.customer.findMany({ where: { status: { in: ['ACTIVE', 'DEACTIVATION_REQUESTED', 'DEACTIVATED'] }, ...(areaId ? { areaId } : {}) }, include: { area: { include: { branch: true } } }, orderBy: { number: 'asc' } });
    return cs.filter((c) => sc.all || !c.area?.branch?.isMaster);
  }

  async balances(a: Actor, q: { area?: string; asOf?: string }) {
    const cs = await this.visibleCustomers(a, q.area);
    const figs = await this.customerFigures(cs.map((c) => c.id));
    const last = await this.prisma.$queryRawUnsafe<{ customer_id: string; d: Date }[]>(
      `SELECT customer_id, MAX(posting_date) AS d FROM transactions WHERE status = 'POSTED' AND customer_id IS NOT NULL AND method IS NOT NULL AND amount > 0
         AND type IN ('payment', 'sale', 'counterSale', 'bottleSale', 'receipt', 'rental') GROUP BY customer_id`);
    const lastPaid = new Map(last.map((r) => [r.customer_id, fromDbDate(r.d)]));
    const today = todayPk();
    const rows = cs.map((c) => {
      const f = figs.get(c.id) ?? { water: 0, depositPaid: 0, bottles: 0, depositNeeded: 0, depositDue: 0 };
      const lp = lastPaid.get(c.id) ?? null;
      return {
        id: c.id, number: c.number, name: c.name, phone: c.phone, area: c.area?.name ?? null, status: c.status,
        water: f.water, bottles: f.bottles, depositNeeded: f.depositNeeded, depositPaid: f.depositPaid, depositDue: f.depositDue,
        totalToPay: Math.max(0, f.water) + Math.max(0, f.depositDue), creditLimit: c.creditLimit, overLimit: f.water > c.creditLimit,
        lastPayment: lp, daysSincePayment: lp ? daysBetween(lp, today) : null,
      };
    });
    const sum = (k: 'water' | 'bottles' | 'depositDue' | 'depositPaid' | 'totalToPay') => rows.reduce((s, r) => s + r[k], 0);
    return {
      totals: {
        owed: rows.reduce((s, r) => s + Math.max(0, r.water), 0), advances: rows.reduce((s, r) => s + Math.max(0, -r.water), 0),
        depositDue: rows.reduce((s, r) => s + Math.max(0, r.depositDue), 0), depositRefundable: rows.reduce((s, r) => s + Math.max(0, -r.depositDue), 0),
        depositPaid: sum('depositPaid'), bottles: sum('bottles'), totalToPay: sum('totalToPay'), overLimit: rows.filter((r) => r.overLimit).length,
      },
      rows,
    };
  }

  async areas(a: Actor, q: { from?: string; to?: string }) {
    const { from, to } = range(q.from, q.to);
    const sc = await this.scope(a);
    const areas = await this.prisma.serviceArea.findMany({ where: { branchId: { in: [...sc.ids] } }, include: { branch: true, rider: true }, orderBy: { id: 'asc' } });
    const cs = await this.visibleCustomers(a);
    const figs = await this.customerFigures(cs.map((c) => c.id));
    const sold = await this.sold(from, to);
    const visits = await this.prisma.visit.findMany({ where: { date: { gte: toDbDate(from), lte: toDbDate(to) } }, include: { customer: { select: { areaId: true } } } });
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const rows = areas.map((ar) => {
      const mine = cs.filter((c) => c.areaId === ar.id);
      const active = mine.filter((c) => c.status === 'ACTIVE');
      const f = mine.map((c) => figs.get(c.id)).filter(Boolean) as any[];
      const s = sold.filter((x) => x.areaId === ar.id).reduce((t, x) => add(t, x), zero());
      return {
        id: ar.id, name: ar.name, branch: ar.branch.name, rider: ar.rider?.name ?? null, days: ar.deliveryDays.map((d) => DAYS[d]).join(', '), active: ar.active,
        customers: active.length, newCustomers: active.filter((c) => { const d = todayPk(c.createdAt); return d >= from && d <= to; }).length,
        bottlesWithCustomers: f.reduce((t, x) => t + x.bottles, 0),
        owed: f.reduce((t, x) => t + Math.max(0, x.water), 0), advances: f.reduce((t, x) => t + Math.max(0, -x.water), 0),
        depositDue: f.reduce((t, x) => t + Math.max(0, x.depositDue), 0),
        ...s, notDelivered: visits.filter((v) => v.customer?.areaId === ar.id).length,
      };
    });
    return { from, to, rows };
  }

  async branches(a: Actor, q: { from?: string; to?: string }) {
    const { from, to } = range(q.from, q.to);
    const sc = await this.scope(a);
    const sold = await this.sold(from, to);
    const exp = await this.prisma.$queryRawUnsafe<{ branch: string | null; amt: bigint }[]>(
      `SELECT COALESCE(t.branch_id, u.branch_id) AS branch, SUM(l.debit - l.credit)::bigint AS amt
         FROM transaction_lines l JOIN accounts a ON a.id = l.account_id JOIN transactions t ON t.id = l.transaction_id LEFT JOIN users u ON u.id = t.created_by_id
        WHERE t.status = 'POSTED' AND a.type = 'EXPENSE' AND l.posting_date BETWEEN $1::date AND $2::date GROUP BY 1`, from, to);
    const cashNow = await this.prisma.$queryRawUnsafe<{ branch: string | null; amt: bigint }[]>(
      `SELECT COALESCE(a.branch_id, u.branch_id) AS branch, SUM(b.balance)::bigint AS amt FROM account_balances b JOIN accounts a ON a.id = b.account_id
         LEFT JOIN users u ON u.id = a.user_id WHERE a.code LIKE 'cash:%' OR a.code LIKE 'branch-cash:%' GROUP BY 1`);
    const cs = await this.visibleCustomers(a);
    const figs = await this.customerFigures([]);
    return {
      from, to,
      rows: sc.branches.map((b) => {
        const s = sold.filter((x) => x.branchId === b.id).reduce((t, x) => add(t, x), zero());
        const mine = cs.filter((c) => c.area?.branchId === b.id);
        return {
          id: b.id, name: b.name, isMaster: b.isMaster, ...s,
          expenses: Number(exp.find((e) => e.branch === b.id)?.amt ?? 0), cashNow: Number(cashNow.find((e) => e.branch === b.id)?.amt ?? 0),
          customers: mine.filter((c) => c.status === 'ACTIVE').length, bottlesWithCustomers: mine.reduce((t, c) => t + (figs.get(c.id)?.bottles ?? 0), 0),
          channels: CHANNELS.map((ch) => ({ channel: ch, ...sold.filter((x) => x.branchId === b.id && x.channel === ch).reduce((t, x) => add(t, x), zero()) })),
        };
      }),
    };
  }

  // ------------------------------------------------------------------ segments

  async segmentSettings(): Promise<SegmentSettings> {
    const r = await this.prisma.appSetting.findUnique({ where: { key: 'segments' } });
    return { ...SEGMENT_DEFAULTS, ...((r?.value as any) || {}) };
  }

  async setSegmentSettings(a: Actor, v: Partial<SegmentSettings>) {
    const cur = await this.segmentSettings();
    const next = { ...cur };
    for (const k of Object.keys(SEGMENT_DEFAULTS) as (keyof SegmentSettings)[]) {
      if (v[k] == null) continue;
      if (!Number.isInteger(v[k]) || v[k]! < 0) throw new BadRequestException('Use whole numbers, 0 or more.');
      next[k] = v[k]!;
    }
    if (next.slippingDays >= next.lostDays) throw new BadRequestException('"Slipping" days must be fewer than "Lost" days.');
    if (next.regularPerMonth >= next.heavyPerMonth) throw new BadRequestException('"Regular" bottles must be fewer than "Heavy" bottles.');
    if (next.dropPct > 100) throw new BadRequestException('The drop is a percentage (0–100).');
    await this.prisma.appSetting.upsert({ where: { key: 'segments' }, update: { value: next, updatedById: a.id }, create: { key: 'segments', value: next, updatedById: a.id } });
    await this.audit.log(a, 'Segment rules changed', 'segments', null, { before: cur, after: next });
    return next;
  }

  /**
   * New: opened within `newDays`. Lost: no purchase for `lostDays` (or never bought after the new period).
   * Slipping: no purchase for `slippingDays`, or the last 30 days are below `dropPct`% of their usual month.
   * Otherwise by bottles per month over the last 90 days: Heavy ≥ heavyPerMonth, Regular ≥ regularPerMonth, else Occasional.
   */
  async segments(a: Actor, q: { asOf?: string; area?: string }) {
    const asOf = q.asOf && isIsoDate(q.asOf) ? q.asOf : todayPk();
    const st = await this.segmentSettings();
    const cs = (await this.visibleCustomers(a, q.area)).filter((c) => c.status === 'ACTIVE');
    const sold = (await this.sold(addDays(asOf, -89), asOf)).filter((s) => s.customerId);
    const last = await this.prisma.$queryRawUnsafe<{ customer_id: string; d: Date }[]>(
      `SELECT COALESCE(t.customer_id, (t.data->>'allocatedTo')::uuid) AS customer_id, MAX(t.posting_date) AS d FROM transactions t
        WHERE t.status = 'POSTED' AND t.type IN ('sale', 'counterSale', 'noqrSale') AND t.posting_date <= $1::date GROUP BY 1`, asOf);
    const lastBuy = new Map(last.filter((r) => r.customer_id).map((r) => [r.customer_id, fromDbDate(r.d)!]));
    const rows = cs.map((c) => {
      const mine = sold.filter((s) => s.customerId === c.id);
      const n = (s: Sold) => s.r19 + s.r13;
      const b90 = mine.reduce((t, s) => t + n(s), 0);
      const b30 = mine.filter((s) => s.date > addDays(asOf, -30)).reduce((t, s) => t + n(s), 0);
      const before60 = b90 - b30; // the 60 days before the last 30
      const usual = before60 / 2;
      const avg = Math.round((b90 / 3) * 10) / 10;
      const opened = todayPk(c.createdAt);
      const age = daysBetween(opened, asOf);
      const lb = lastBuy.get(c.id) ?? null;
      const since = lb ? daysBetween(lb, asOf) : null;
      let segment: (typeof SEGMENTS)[number];
      let why: string;
      if (age < st.newDays) { segment = 'New'; why = `Opened ${age} days ago`; }
      else if (since == null || since >= st.lostDays) { segment = 'Lost'; why = since == null ? 'No purchase yet' : `No purchase for ${since} days`; }
      else if (since >= st.slippingDays) { segment = 'Slipping'; why = `No purchase for ${since} days`; }
      else if (usual > 0 && b30 < (usual * st.dropPct) / 100) { segment = 'Slipping'; why = `${b30} bottles in the last 30 days vs about ${Math.round(usual)} usually`; }
      else if (avg >= st.heavyPerMonth) { segment = 'Heavy'; why = `${avg} bottles a month`; }
      else if (avg >= st.regularPerMonth) { segment = 'Regular'; why = `${avg} bottles a month`; }
      else { segment = 'Occasional'; why = `${avg} bottles a month`; }
      return { id: c.id, number: c.number, name: c.name, phone: c.phone, area: c.area?.name ?? null, opened, lastPurchase: lb, daysSince: since, last30: b30, perMonth: avg, segment, why };
    });
    const counts = Object.fromEntries(SEGMENTS.map((s) => [s, rows.filter((r) => r.segment === s).length]));
    return { asOf, settings: st, counts, rows };
  }

  // ------------------------------------------------------------------ month-end (owner)

  private async closeRoles() {
    const reps = await this.prisma.user.findMany({ where: { role: 'BRANCH_REP' }, include: { branch: true } });
    return [{ role: 'owner', name: 'Owner' }, { role: 'admin', name: 'Admin (riders)' }, { role: 'accountant', name: 'Accountant' }, ...reps.map((r) => ({ role: 'rep:' + r.id, name: `Branch rep ${r.name}${r.branch ? ' (' + r.branch.name + ')' : ''}` }))];
  }

  async monthEnd(month?: string) {
    const m = isMonth(month) ? month : ym(todayPk());
    const start = m + '-01', end = monthEnd(m);
    const open: { role: string; name: string; dates: string[] }[] = [];
    for (const r of await this.closeRoles()) {
      const days = await this.prisma.$queryRawUnsafe<{ d: Date }[]>(
        `SELECT DISTINCT posting_date AS d FROM transactions WHERE lock_role = $1 AND posting_date BETWEEN $2::date AND $3::date
          AND NOT EXISTS (SELECT 1 FROM day_closes c WHERE c.role = $1 AND c.date = transactions.posting_date AND c.reopened_at IS NULL) ORDER BY 1`, r.role, start, end);
      if (days.length) open.push({ ...r, dates: days.map((x) => fromDbDate(x.d)!) });
    }
    const [returns, handovers, moves, notices, orders, complaints] = await Promise.all([
      this.prisma.bottleMove.count({ where: { status: 'PENDING', postingDate: { lte: toDbDate(end) } } }),
      this.prisma.handover.count({ where: { status: 'OPEN' } }),
      this.prisma.transaction.count({ where: { type: 'balMove', status: 'PENDING', postingDate: { lte: toDbDate(end) } } }),
      this.prisma.paymentNotice.count({ where: { status: 'OPEN' } }),
      this.prisma.storeOrder.count({ where: { status: 'OPEN' } }),
      this.prisma.complaint.count({ where: { status: 'OPEN' } }),
    ]);
    const noqr = (await this.deliveries.unallocated(end)).length;
    const checks = [
      { key: 'closes', label: 'Every day with entries is closed', count: open.reduce((s, o) => s + o.dates.length, 0), blocking: true, detail: open.map((o) => `${o.name}: ${o.dates.length} open day${o.dates.length > 1 ? 's' : ''}`).join(' · ') },
      { key: 'returns', label: 'Bottle returns waiting for approval', count: returns, blocking: true, link: '/approvals' },
      { key: 'noqr', label: 'No-QR sales not allocated', count: noqr, blocking: true, link: '/approvals' },
      { key: 'moves', label: 'Balance moves waiting for approval', count: moves, blocking: true, link: '/approvals' },
      { key: 'handovers', label: 'Handovers in transit (cash and stock)', count: handovers, blocking: true, link: '/handovers' },
      { key: 'notices', label: 'Customer payment notices not checked', count: notices, blocking: false, link: '/bank' },
      { key: 'orders', label: 'Store orders not delivered', count: orders, blocking: false, link: '/store' },
      { key: 'complaints', label: 'Open complaints', count: complaints, blocking: false, link: '/approvals' },
    ];
    return { month: m, end, ready: checks.every((c) => !c.blocking || !c.count), checks, openDays: open, trialBalance: await this.trialBalance(end), pnl: await this.pnl(m, m) };
  }

  /** Balances at a date. Customer accounts are shown as two totals (water accounts, deposits held). */
  async trialBalance(asOf: string) {
    const rows = await this.prisma.$queryRawUnsafe<{ code: string; name: string; type: string; customer_id: string | null; bal: bigint }[]>(
      `SELECT a.code, a.name, a.type::text AS type, a.customer_id, COALESCE(SUM(l.debit - l.credit), 0)::bigint AS bal
         FROM accounts a JOIN transaction_lines l ON l.account_id = a.id JOIN transactions t ON t.id = l.transaction_id
        WHERE t.status = 'POSTED' AND l.posting_date <= $1::date GROUP BY a.id`, asOf);
    const lines: { code: string; name: string; type: string; debit: number; credit: number }[] = [];
    const custAr = rows.filter((r) => r.code.startsWith('ar:')), custDep = rows.filter((r) => r.code.startsWith('dep:'));
    const net = (rs: typeof rows) => rs.reduce((s, r) => s + Number(r.bal), 0);
    const push = (code: string, name: string, type: string, b: number) => { if (b) lines.push({ code, name, type, debit: b > 0 ? b : 0, credit: b < 0 ? -b : 0 }); };
    const typeOrder = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];
    for (const r of rows.filter((x) => !x.customer_id).sort((p, q) => typeOrder.indexOf(p.type) - typeOrder.indexOf(q.type) || p.code.localeCompare(q.code))) push(r.code, r.name, r.type, Number(r.bal));
    push('ar:*', `Customers: water accounts (${custAr.length})`, 'ASSET', net(custAr));
    push('dep:*', `Customers: deposits held (${custDep.length})`, 'LIABILITY', net(custDep));
    lines.sort((p, q) => typeOrder.indexOf(p.type) - typeOrder.indexOf(q.type));
    const debit = lines.reduce((s, l) => s + l.debit, 0), credit = lines.reduce((s, l) => s + l.credit, 0);
    return { asOf, lines, debit, credit, balanced: debit === credit };
  }

  // ------------------------------------------------------------------ map

  async map(a: Actor, q: { date?: string; area?: string }) {
    const date = q.date && isIsoDate(q.date) ? q.date : todayPk();
    const cs = (await this.visibleCustomers(a, q.area)).filter((c) => c.status !== 'DEACTIVATED');
    const route = await this.deliveries.route(a, date);
    const stops = new Map(route.stops.map((s: any) => [s.customer.id, s]));
    const pins = cs.filter((c) => c.pinLat != null).map((c) => {
      const s: any = stops.get(c.id);
      return {
        id: c.id, number: c.number, name: c.name, phone: c.phone, address: c.address, area: c.area?.name ?? null, areaId: c.areaId,
        lat: Number(c.pinLat), lng: Number(c.pinLng),
        today: s ? { kind: s.kind, status: s.status, deliveredAt: s.deliveredAt, reason: s.notDeliveredReason } : null,
      };
    });
    const unpinned = cs.filter((c) => c.pinLat == null && stops.has(c.id)).map((c) => ({ id: c.id, number: c.number, name: c.name, phone: c.phone, address: c.address, area: c.area?.name ?? null }));
    const staff = (await this.prisma.staffLocation.findMany({ where: { status: { not: 'OFF' }, user: { active: true, role: 'BRANCH_REP' } }, include: { user: { include: { branch: true } } } }))
      .filter((l) => canViewAll(a) || !l.user.branch?.isMaster)
      .map((l) => ({ id: l.userId, name: l.user.name, phone: l.user.phone, branch: l.user.branch?.name ?? null, status: l.status, lat: l.lat != null ? Number(l.lat) : null, lng: l.lng != null ? Number(l.lng) : null, at: l.updatedAt }));
    const live = date === todayPk();
    const riders = [];
    for (const u of await this.prisma.user.findMany({ where: { active: true, role: 'RIDER' }, include: { location: true, ridesAreas: true, branch: true }, orderBy: { name: 'asc' } })) {
      if (!canViewAll(a) && u.branch?.isMaster) continue;
      if (q.area && !u.ridesAreas.some((x) => x.id === q.area)) continue;
      const loc = u.location && u.location.status !== 'OFF' ? u.location : null;
      let pending = 0, next: { id: string; name: string; number: string; lat: number; lng: number } | null = null;
      if (live) {
        const left = (await this.deliveries.route(a, date, u.id)).stops.filter((s: any) => s.status === 'pending');
        pending = left.length;
        const n: any = left.find((s: any) => s.customer.pin);
        if (n) next = { id: n.customer.id, name: n.customer.name, number: n.customer.number, lat: n.customer.pin.lat, lng: n.customer.pin.lng };
      }
      riders.push({
        id: u.id, name: u.name, phone: u.phone, areas: u.ridesAreas.map((x) => x.name),
        status: loc?.status ?? 'OFF', lat: loc?.lat != null ? Number(loc.lat) : null, lng: loc?.lng != null ? Number(loc.lng) : null, at: loc?.updatedAt ?? null,
        pending, next,
      });
    }
    return { date, pins, staff, riders, unpinned, withoutPin: cs.filter((c) => c.pinLat == null).length };
  }
}
