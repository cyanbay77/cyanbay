import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { CustomerStatus } from '../generated/prisma/enums';
import { PrismaService } from '../common/prisma.service';
import { noteCodes } from '../setup/products';
import { Actor, canViewAll } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { INTERNAL, LedgerService } from '../ledger/ledger.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { ADM, StockService } from '../stock/stock.service';
import { addDays, isMonth, monthEnd, monthsBetween, range, ReportsService, ym } from './reports.service';
import { RegisterEditService } from './register-edit.service';

const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
const OVERDUE_MS = 24 * 36e5;
const ACCOUNTS = [['jazz', 'JazzCash'], ['bank', 'Bank']];
interface Holder { userId: string | null; code: string | null; name: string; role: string | null; branch: string | null; cash: number | null; transit: number; stock: Record<string, number> | null; stockNote: string | null }
interface FlowNode { label: string; values: number[]; total: number; children?: FlowNode[] }

/**
 * The management web app's own screens: dashboard figures, off-day notifications, the register, litres sold, system vs meter,
 * the cash flow tree, rider activity, the delivery plan and the customers table. The owner and the admin see every branch.
 */
@Injectable()
export class ManagementService {
  constructor(private prisma: PrismaService, private reports: ReportsService, private ledger: LedgerService, private loyalty: LoyaltyService, private stock: StockService, private edits: RegisterEditService) {}

  /** Cash and stock with each person and account. For a past day: at its end, with nothing shown in transit. */
  async holdings(a: Actor, all: boolean, upTo?: string) {
    const [users, balances, open, stock] = await Promise.all([
      this.prisma.user.findMany({ where: { active: true, role: { not: 'ACCOUNTANT' } }, include: { branch: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }] }),
      upTo ? this.prisma.$queryRaw<{ code: string; balance: bigint }[]>`SELECT a.code, SUM(l.debit - l.credit)::bigint AS balance FROM transaction_lines l JOIN accounts a ON a.id = l.account_id
          WHERE (a.code LIKE 'cash:%' OR a.code IN ('jazz','bank')) AND l.posting_date <= ${upTo}::date GROUP BY a.code`
        : this.prisma.$queryRaw<{ code: string; balance: bigint }[]>`SELECT code, balance FROM account_balances WHERE code LIKE 'cash:%' OR code IN ('jazz','bank')`,
      upTo ? [] : this.prisma.handover.findMany({ where: { status: 'OPEN' } }),
      this.stock.summary(a, upTo),
    ]);
    // each person's cash without what he has already sent; that is shown once, in transit
    const visible = users.filter((u) => all || (u.role !== 'OWNER' && !u.branch?.isMaster));
    const ids = new Set(visible.map((u) => u.id));
    const sent = open.filter((h) => ids.has(h.fromUserId)), cashSent = sent.filter((h) => h.kind === 'CASH');
    const balance = (code: string) => Number(balances.find((b) => b.code === code)?.balance ?? 0);
    const places = new Map(stock.places.map((p) => [p.holder, p]));
    const holders: Holder[] = [];
    const free = (p: (typeof stock.places)[number]) => Object.fromEntries(p.items.map((i) => [i.productId, i.free]));
    const order = ['OWNER', 'ADMIN', 'BRANCH_REP', 'RIDER'];
    for (const u of [...visible].sort((x, y) => order.indexOf(x.role) - order.indexOf(y.role))) {
      const transit = sum(cashSent.filter((h) => h.fromUserId === u.id), (h) => h.amount);
      const place = u.role === 'RIDER' ? undefined : stock.places.find((p) => (u.role === 'OWNER' ? p.master : p.holder === (u.role === 'ADMIN' ? ADM : u.branchId)));
      const shown = place ? places.get(place.holder) : undefined; // two people at one place: the bottles are listed once
      if (place) places.delete(place.holder);
      holders.push({ userId: u.id, code: 'cash:' + u.id, name: u.name, role: u.role, branch: u.branch?.name ?? null, cash: balance('cash:' + u.id) - transit, transit, stock: shown ? free(shown) : null, stockNote: u.role === 'RIDER' ? 'with admin' : place && !shown ? 'counted above' : null });
    }
    for (const p of places.values()) if (p.items.some((i) => i.qty)) holders.push({ userId: null, code: null, name: p.name, role: null, branch: p.name, cash: null, transit: 0, stock: free(p), stockNote: null });
    if (all) for (const [code, name] of ACCOUNTS) holders.push({ userId: null, code, name, role: null, branch: null, cash: balance(code), transit: 0, stock: null, stockNote: null });
    const transitStock = Object.fromEntries(stock.products.map((p) => [p.id, sum(stock.places, (x) => x.items.find((i) => i.productId === p.id)?.inTransit ?? 0)]));
    const transitCash = sum(cashSent, (h) => h.amount);
    return { products: stock.products, holders, sent, cashSent, transitCash, inTransit: { cash: transitCash, stock: transitStock },
      total: { cash: sum(holders, (h) => h.cash ?? 0) + transitCash, stock: Object.fromEntries(stock.products.map((p) => [p.id, sum(holders, (h) => h.stock?.[p.id] ?? 0) + transitStock[p.id]])) } };
  }

  // ------------------------------------------------------------------ dashboard

  async dashboard(a: Actor) {
    const today = todayPk(), sc = await this.reports.scope(a), all = sc.all;
    const inScope = (branchId: string | null) => (branchId == null ? all : sc.ids.has(branchId));
    const [sold, goods, held, customers] = await Promise.all([
      this.reports.sold(today, today),
      this.prisma.transaction.findMany({ where: { type: 'bottleSale', status: 'POSTED', postingDate: toDbDate(today) }, select: { branchId: true, data: true } }),
      this.holdings(a, all),
      this.reports.visibleCustomers(a),
    ]);
    const figures = await this.reports.customerFigures(customers.map((c) => c.id));
    const f = customers.map((c) => figures.get(c.id)!).filter(Boolean);
    const count = (v: (x: (typeof f)[number]) => number) => ({ amount: sum(f, (x) => Math.max(0, v(x))), customers: f.filter((x) => v(x) > 0).length });
    const mine = sold.filter((s) => inScope(s.branchId)), bottles = goods.filter((g) => inScope(g.branchId));

    const { holders, inTransit, total, sent, cashSent, transitCash } = held;

    const pnl = all ? (await this.reports.pnl(ym(today), ym(today))).totals : null;
    return {
      date: today, products: held.products, holders,
      inTransit, total,
      cashInTransit: { amount: transitCash, count: cashSent.length }, overdue: sent.filter((h) => Date.now() - h.createdAt.getTime() >= OVERDUE_MS).length,
      sales: { amount: sum(mine, (s) => s.revenue) + sum(bottles, (g: any) => g.data?.bill ?? 0), count: mine.filter((s) => s.parts.length).length + bottles.length, litres: sum(mine, (s) => s.litres) },
      month: pnl && { month: ym(today), sales: pnl.revenueTotal, expenses: pnl.expensesTotal, profit: pnl.netTotal },
      owed: { water: count((x) => x.water), deposit: count((x) => x.depositDue) }, advances: { water: count((x) => -x.water), deposit: count((x) => -x.depositDue) },
    };
  }

  // ------------------------------------------------------------------ notifications (off-day bookings)

  async notifications(a: Actor) {
    const today = todayPk();
    const rows = await this.prisma.offDayBooking.findMany({
      where: canViewAll(a) ? {} : { customer: { OR: [{ areaId: null }, { area: { branch: { isMaster: false } } }] } },
      include: { customer: { include: { area: { include: { rider: true } } } }, reads: { where: { userId: a.id } } }, orderBy: { createdAt: 'desc' }, take: 60,
    });
    const out = rows.map((b) => {
      const day = fromDbDate(b.forDate)!, at = b.reads[0]?.readAt;
      return {
        id: b.id, ref: b.ref, customer: { id: b.customer.id, number: b.customer.number, name: b.customer.name, phone: b.customer.phone, address: b.customer.address }, area: b.customer.area?.name ?? null, rider: b.customer.area?.rider?.name ?? null,
        qty: b.qty, amount: b.amount, forDate: day, bookedAt: b.createdAt, status: b.status, state: b.status === 'CANCELLED' ? 'cancelled' : b.status === 'DELIVERED' ? 'delivered' : day === today ? 'today' : day > today ? 'upcoming' : 'past',
        cancelledAt: b.cancelledAt, cancelledBy: b.cancelledBy, cancelReason: b.cancelReason,
        unread: !at || (!!b.cancelledAt && b.cancelledAt > at), // a cancellation is news again
      };
    });
    return { unread: out.filter((x) => x.unread).length, rows: out };
  }

  /** Marks these bookings (or all that are shown) as read for this person only. */
  async markRead(a: Actor, ids?: string[]) {
    const shown = (await this.notifications(a)).rows.filter((r) => r.unread && (!ids || ids.includes(r.id))).map((r) => r.id);
    await this.prisma.$transaction([
      this.prisma.offDayRead.deleteMany({ where: { userId: a.id, bookingId: { in: shown } } }),
      this.prisma.offDayRead.createMany({ data: shown.map((bookingId) => ({ userId: a.id, bookingId })), skipDuplicates: true }),
    ]);
    return { marked: shown.length };
  }

  // ------------------------------------------------------------------ register (owner)

  async register(q: { from?: string; to?: string }) {
    const { from, to } = range(q.from, q.to);
    if (from < addDays(to, -190)) throw new BadRequestException('Pick a period of six months or less.');
    const [txs, users, branches, customers] = await Promise.all([
      this.prisma.transaction.findMany({ where: { status: 'POSTED', postingDate: { gte: toDbDate(from), lte: toDbDate(to) } }, include: { lines: { include: { account: { select: { code: true, name: true } } } } }, orderBy: [{ postingDate: 'desc' }, { createdAt: 'desc' }] }),
      this.prisma.user.findMany({ select: { id: true, branchId: true } }),
      this.prisma.branch.findMany(),
      this.prisma.customer.findMany({ select: { id: true, name: true, number: true, idn: true, area: { select: { branchId: true } } } }),
    ]);
    const cust = new Map(customers.map((c) => [c.id, c])), staff = new Map(users.map((u) => [u.id, u.branchId])), branch = new Map(branches.map((b) => [b.id, b.name]));
    const shown = await noteCodes(this.prisma);
    const blocked = await this.edits.blockedMap(txs);
    const isCash = (code: string) => code.startsWith('cash:') || code === 'jazz' || code === 'bank';
    const rows = txs.map((t) => {
      const c = t.customerId ? cust.get(t.customerId) : null, d = t.data as any, last = (d?.history ?? []).at(-1);
      const branchId = t.branchId ?? c?.area?.branchId ?? staff.get(t.createdById ?? '') ?? null;
      const side = (k: 'debit' | 'credit') => t.lines.filter((l) => l[k]).map((l) => ({ code: l.account.code, name: l.account.name, amount: l[k] }));
      return {
        id: t.id, ref: t.ref, type: t.type, date: fromDbDate(t.postingDate)!, createdAt: t.createdAt, branchId, branch: branchId ? branch.get(branchId) ?? null : null, internal: INTERNAL.includes(t.type),
        customer: c ? { id: c.id, name: c.name, number: c.number, idn: c.idn } : null, description: shown(t.note, t.type), by: t.createdBy, edited: !!d?.history?.length, amount: d?.bill || t.amount || sum(t.lines, (l) => l.debit),
        sales: sum(t.lines.filter((l) => l.account.code.startsWith('rev:')), (l) => l.credit - l.debit), pl: sum(t.lines.filter((l) => /^(rev|exp):/.test(l.account.code)), (l) => l.credit - l.debit),
        cash: sum(t.lines.filter((l) => isCash(l.account.code)), (l) => l.debit - l.credit), debits: side('debit'), credits: side('credit'),
        updatedBy: last ? (last.editedBy ?? last.by ?? null) : null, updatedAt: last?.at ?? null, blocked: blocked.get(t.id) ?? null,
      };
    });
    return { from, to, rows };
  }

  // ------------------------------------------------------------------ litres sold, system vs meter

  /** One row per day, branch, area (or the counter) and product. The screen adds them up by day, week or month. */
  async litres(a: Actor, q: { from?: string; to?: string }) {
    const to = q.to && isIsoDate(q.to) ? q.to : todayPk(), { from } = range(q.from || ym(addDays(to, -334)) + '-01', to);
    const sc = await this.reports.scope(a);
    const [sold, products, areas] = await Promise.all([
      this.reports.sold(from, to), this.prisma.product.findMany({ where: { litres: { gt: 0 } }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
      this.prisma.serviceArea.findMany({ where: { branchId: { in: [...sc.ids] } }, orderBy: { name: 'asc' } }),
    ]);
    const out = new Map<string, { date: string; branchId: string | null; areaId: string | null; productId: string; qty: number; litres: number; sales: number }>();
    for (const s of sold) {
      if (s.branchId == null ? !sc.all : !sc.ids.has(s.branchId)) continue;
      const areaId = s.channel === 'Counter' ? 'COUNTER' : s.areaId;
      for (const p of s.parts) {
        if (!products.some((x) => x.id === p.productId)) continue;
        const k = [s.date, s.branchId, areaId, p.productId].join('|');
        const r = out.get(k) ?? out.set(k, { date: s.date, branchId: s.branchId, areaId, productId: p.productId, qty: 0, litres: 0, sales: 0 }).get(k)!;
        r.qty += p.qty; r.litres += p.litres; r.sales += p.sales;
      }
    }
    return { from, to, products: products.map((p) => ({ id: p.id, name: p.name })), branches: sc.branches.map((b) => ({ id: b.id, name: b.name })), areas: areas.map((x) => ({ id: x.id, name: x.name, branchId: x.branchId })), rows: [...out.values()].sort((x, y) => y.date.localeCompare(x.date)) };
  }

  /** Day by day at each branch with a meter: litres pumped (closing less opening reading) against litres sold in the system. */
  async meterDaily(a: Actor, q: { from?: string; to?: string }) {
    const to = q.to && isIsoDate(q.to) ? q.to : todayPk(), { from } = range(q.from || addDays(to, -29), to);
    const branches = (await this.reports.scope(a)).branches.filter((b) => b.hasMeter && !b.isMaster);
    const readings = await this.prisma.meterReading.findMany({ where: { branchId: { in: branches.map((b) => b.id) }, date: { lte: toDbDate(to) } }, orderBy: { date: 'asc' } });
    // litres are needed from each branch's last reading before the period
    const starts = branches.map((b) => {
      const own = readings.filter((r) => r.branchId === b.id), last = own.filter((r) => fromDbDate(r.date)! < from).pop();
      const opened = fromDbDate(b.openedOn) ?? addDays(from, -365), first = own[0] ? fromDbDate(own[0].date)! : opened; // a reading can be older than the opening date in Setup
      return { b, last, since: last ? addDays(fromDbDate(last.date)!, 1) : first < opened ? first : opened };
    });
    const sold = starts.length ? await this.reports.sold(starts.map((s) => s.since).concat(from).sort()[0], to) : [];
    const rows: any[] = [];
    for (const { b, last, since } of starts) {
      const litres = new Map<string, number>();
      for (const s of sold) if (s.branchId === b.id && s.date >= since) litres.set(s.date, (litres.get(s.date) ?? 0) + s.litres);
      // a reading answers for every litre since the reading before it, so days without one wait for the next
      let open = last?.reading ?? b.meterStart, first = since, waiting: any[] = [], total = sum([...litres].filter(([d]) => d < from), ([, l]) => l);
      for (let d = from < since ? since : from; d <= to; d = addDays(d, 1)) {
        const r = readings.find((x) => x.branchId === b.id && fromDbDate(x.date) === d), day = litres.get(d) ?? 0, pct = Number(b.meterLossPct);
        total += day;
        if (!r && !day) continue;
        const qty = Math.round(r ? total : day), allowed = Math.round((qty * pct) / 100), pumped = r ? r.reading - open : null, diff = pumped == null ? null : pumped - qty;
        const row = { date: d, since: r && first < d ? first : null, branchId: b.id, branch: b.name, open, close: r?.reading ?? null, pumped, sold: qty, diff, pct: diff == null || !qty ? null : Math.round((diff / qty) * 1000) / 10, allowed, allowedPct: pct, status: diff == null ? 'waiting' : Math.abs(diff) > allowed ? 'over' : 'ok', reason: r?.note ?? null };
        rows.push(row);
        if (!r) { waiting.push(row); continue; }
        for (const w of waiting) w.status = 'counted';
        open = r.reading; first = addDays(d, 1); waiting = []; total = 0;
      }
    }
    return { from, to, branches: branches.map((b) => ({ id: b.id, name: b.name })), rows: rows.sort((x, y) => y.date.localeCompare(x.date) || x.branch.localeCompare(y.branch)) };
  }

  // ------------------------------------------------------------------ cash flow tree (owner)

  /** Twelve months: opening cash per holder, money in and out (grouped down to the customer or category), closing cash per holder. */
  async cashTree(to?: string) {
    const end = isMonth(to) ? to : ym(todayPk()), start = ym(addDays(end + '-01', -330)), months = monthsBetween(start, end).slice(-12), first = months[0] + '-01';
    const accounts = await this.prisma.account.findMany({ where: { OR: [{ code: { startsWith: 'cash:' } }, { code: { startsWith: 'branch-cash:' } }, { code: { in: ['jazz', 'bank'] } }] }, include: { user: { include: { branch: true } } } });
    const acc = new Map(accounts.map((x) => [x.id, x])), ids = [...acc.keys()];
    const before = await this.prisma.transactionLine.groupBy({ by: ['accountId'], where: { accountId: { in: ids }, postingDate: { lt: toDbDate(first) }, transaction: { status: 'POSTED' } }, _sum: { debit: true, credit: true } });
    const txs = await this.prisma.transaction.findMany({
      where: { status: 'POSTED', postingDate: { gte: toDbDate(first), lte: toDbDate(monthEnd(end)) }, lines: { some: { accountId: { in: ids } } } },
      select: { type: true, postingDate: true, customerId: true, data: true, lines: { select: { accountId: true, debit: true, credit: true, account: { select: { code: true, name: true } } } } },
    });
    const customers = new Map((await this.prisma.customer.findMany({ select: { id: true, name: true, number: true, area: { select: { name: true } } } })).map((c) => [c.id, c]));
    const zero = () => months.map(() => 0);
    const change = new Map(ids.map((id) => [id, zero()]));
    const root = (): FlowNode => ({ label: '', values: zero(), total: 0, children: [] });
    const inn = root(), out = root();
    const put = (tree: FlowNode, path: string[], i: number, v: number) => {
      let n = tree; n.values[i] += v; n.total += v;
      for (const label of path) { n.children ??= []; let k = n.children.find((x) => x.label === label); if (!k) n.children.push((k = { label, values: zero(), total: 0 })); k.values[i] += v; k.total += v; n = k; }
    };
    for (const t of txs) {
      const i = months.indexOf(ym(fromDbDate(t.postingDate)!)), cash = t.lines.filter((l) => acc.has(l.accountId)), delta = sum(cash, (l) => l.debit - l.credit), d = t.data as any;
      for (const l of cash) change.get(l.accountId)![i] += l.debit - l.credit;
      if (!delta) continue; // moved between our own people and accounts
      const c = customers.get(t.customerId ?? d?.allocatedTo ?? ''), who = c && `${c.name} · ${c.number}`, u = acc.get(cash[0].accountId)!.user;
      const other = t.type === 'journal' || t.type === 'adjust' ? 'Ledger adjustments' : t.type === 'shortage' ? 'Cash over at the count' : t.lines.find((l) => !acc.has(l.accountId))?.account.name ?? 'Other';
      if (delta > 0) put(inn, u?.role === 'RIDER' && (c || t.type === 'noqrSale') ? ['Delivery', c?.area?.name ?? 'No area', who ?? 'No-QR sales (not yet allocated)'] : u?.role === 'BRANCH_REP' && ['counterSale', 'bottleSale', 'payment', 'rental'].includes(t.type) ? ['Branch · ' + (u.branch?.name ?? u.name), who ?? 'Walk-in customers'] : who ? ['Customer payments (JazzCash, bank, office)', who] : ['Other receipts', other], i, delta);
      else {
        const costs = t.lines.filter((l) => l.account.code.startsWith('exp:') && l.debit);
        if (costs.length && !who) for (const l of costs) put(out, ['Expenses', l.account.name], i, l.debit); else put(out, who ? ['Deposit refunds', who] : ['Other payments', other], i, -delta);
      }
    }
    const tidy = (n: FlowNode): FlowNode => ({ ...n, children: n.children?.map(tidy).sort((x, y) => Math.abs(y.total) - Math.abs(x.total)) });
    const holders = ids.map((id) => {
      const b = before.find((x) => x.accountId === id)?._sum, moves = change.get(id)!, opening: number[] = [], closing: number[] = [];
      let run = (b?.debit ?? 0) - (b?.credit ?? 0);
      for (const m of moves) { opening.push(run); run += m; closing.push(run); }
      return { code: acc.get(id)!.code, name: acc.get(id)!.name, opening, closing };
    }).filter((h) => [...h.opening, ...h.closing].some(Boolean)).sort((x, y) => x.name.localeCompare(y.name));
    const total = (k: 'opening' | 'closing') => months.map((_, i) => sum(holders, (h) => h[k][i]));
    return { months, holders, opening: total('opening'), closing: total('closing'), moneyIn: tidy(inn), moneyOut: tidy(out), net: months.map((_, i) => inn.values[i] - out.values[i]) };
  }

  // ------------------------------------------------------------------ rider activity

  async riders(a: Actor) {
    const rs = await this.prisma.user.findMany({ where: { role: 'RIDER' }, include: { branch: true, ridesAreas: { select: { name: true } } }, orderBy: { name: 'asc' } });
    const sent = await this.prisma.handover.groupBy({ by: ['fromUserId'], where: { status: 'OPEN', kind: 'CASH' }, _sum: { amount: true } });
    const out = [];
    for (const r of rs) {
      if (!canViewAll(a) && r.branch?.isMaster) continue;
      const cash = await this.ledger.balance('cash:' + r.id).catch(() => 0), transit = sent.find((s) => s.fromUserId === r.id)?._sum.amount ?? 0;
      if (r.active || cash) out.push({ id: r.id, name: r.name, areas: r.ridesAreas.map((x) => x.name), active: r.active, cash, transit, free: cash - transit });
    }
    return out;
  }

  /** Everything one rider did in a day, newest first, with the cash he held after each entry. */
  async riderActivity(a: Actor, riderId: string, date?: string) {
    const day = date && isIsoDate(date) ? date : todayPk();
    const rider = (await this.riders(a)).find((r) => r.id === riderId);
    if (!rider) throw new NotFoundException('Rider not found.');
    const code = 'cash:' + riderId, opening = await this.ledger.balance(code, addDays(day, -1));
    const [txs, close, products] = await Promise.all([
      this.prisma.transaction.findMany({ where: { status: 'POSTED', postingDate: toDbDate(day), OR: [{ createdById: riderId }, { lines: { some: { account: { code } } } }] }, include: { lines: { include: { account: { select: { code: true } } } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.dayClose.findFirst({ where: { role: 'admin', date: toDbDate(day), reopenedAt: null } }), this.prisma.product.findMany(),
    ]);
    const customers = new Map((await this.prisma.customer.findMany({ where: { id: { in: txs.flatMap((t) => [t.customerId, (t.data as any)?.allocatedTo]).filter(Boolean) as string[] } }, include: { area: { include: { branch: true } } } })).map((c) => [c.id, c]));
    const shown = await noteCodes(this.prisma);
    let run = opening;
    const rows = txs.map((t) => {
      const d = t.data as any, c = customers.get(t.customerId ?? d?.allocatedTo ?? ''), q = (id: string) => sum((d?.items ?? []) as { productId: string; qty: number }[], (i) => (i.productId === id ? i.qty : 0));
      const cash = sum(t.lines.filter((l) => l.account.code === code), (l) => l.debit - l.credit), last = d?.history?.at?.(-1);
      run += cash;
      return {
        id: t.id, ref: t.ref, type: t.type, createdAt: t.createdAt, note: shown(t.note, t.type), customer: c ? { id: c.id, name: c.name, number: c.number } : null, area: c?.area?.name ?? null, given: d?.noqr ?? null,
        r19: q('R19'), r13: q('R13'), openL: q('OPEN'), others: (d?.items ?? []).filter((i: any) => !['R19', 'R13', 'OPEN', 'OFF'].includes(i.productId)).map((i: any) => `${i.qty} × ${products.find((p) => p.id === i.productId)?.name ?? i.productId}`).join(', '),
        empties: d?.empties19 ?? 0, bill: d?.bill ?? 0, cash, balance: run, canEdit: !close && (a.role === 'OWNER' || !c?.area?.branch.isMaster) && t.createdById === riderId && !!t.customerId && ['sale', 'payment', 'empties'].includes(t.type), edited: last ? { by: last.editedBy ?? last.by, at: last.at, reason: last.reason ?? null } : null,
      };
    });
    const did = rows.filter((r) => ['sale', 'payment', 'empties', 'noqrSale'].includes(r.type)), t = (k: 'r19' | 'r13' | 'openL' | 'empties' | 'bill') => sum(did, (r) => r[k]);
    return {
      rider, date: day, closed: !!close, opening, closing: run, received: sum(rows, (r) => Math.max(0, r.cash)), collected: sum(rows, (r) => Math.max(0, -r.cash)),
      deliveries: did.filter((r) => r.type === 'sale').length, noQr: did.filter((r) => r.type === 'noqrSale').length, r19: t('r19'), r13: t('r13'), openL: t('openL'), empties: t('empties'), billed: t('bill'), rows: rows.reverse(),
    };
  }

  // ------------------------------------------------------------------ delivery plan, deactivated customers

  /** Who gets a delivery on a date (by default the next day any area delivers), per area, with the usual quantity and what is due. */
  async deliveryPlan(a: Actor, date?: string) {
    const sc = await this.reports.scope(a);
    const areas = await this.prisma.serviceArea.findMany({ where: { active: true, branchId: { in: [...sc.ids] } }, include: { rider: true, branch: true }, orderBy: { name: 'asc' } });
    const weekday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
    let day = date && isIsoDate(date) ? date : addDays(todayPk(), 1);
    if (!date) for (let i = 0; i < 7 && !areas.some((x) => x.deliveryDays.includes(weekday(day))); i++) day = addDays(day, 1);
    const bookings = await this.prisma.offDayBooking.findMany({ where: { forDate: toDbDate(day), status: 'BOOKED', customer: { areaId: { in: areas.map((x) => x.id) } } } });
    const customers = await this.prisma.customer.findMany({ where: { OR: [{ status: 'ACTIVE', areaId: { in: areas.filter((x) => x.deliveryDays.includes(weekday(day))).map((x) => x.id) } }, { id: { in: bookings.map((b) => b.customerId) } }] }, orderBy: [{ address: 'asc' }, { number: 'asc' }] });
    const ids = customers.map((c) => c.id), figures = await this.reports.customerFigures(ids);
    const recent = new Map<string, number[]>();
    for (const s of await this.reports.sold(addDays(todayPk(), -89), todayPk())) if (s.customerId && s.r19 && s.channel !== 'Counter') (recent.get(s.customerId) ?? recent.set(s.customerId, []).get(s.customerId)!).push(s.r19);
    return {
      date: day,
      areas: areas.map((x) => ({
        id: x.id, name: x.name, branch: x.branch.name, rider: x.rider?.name ?? null,
        stops: customers.filter((c) => c.areaId === x.id).map((c) => {
          const f = figures.get(c.id), last = (recent.get(c.id) ?? []).slice(-5), b = bookings.find((y) => y.customerId === c.id);
          return { id: c.id, number: c.number, name: c.name, address: c.address, phone: c.phone, usual: b?.qty ?? (last.length ? Math.round(sum(last, (n) => n) / last.length) : null), booked: !!b, due: Math.max(0, f?.water ?? 0) + Math.max(0, f?.depositDue ?? 0), bottles: f?.bottles ?? 0 };
        }),
      })).filter((x) => x.stops.length),
    };
  }

  async deactivated(a: Actor) {
    const cs = (await this.reports.visibleCustomers(a)).filter((c) => c.status === 'DEACTIVATED'), ids = cs.map((c) => c.id);
    const [figures, log] = [await this.reports.customerFigures(ids), await this.prisma.customerStatusLog.findMany({ where: { customerId: { in: ids }, toStatus: 'DEACTIVATED' }, orderBy: { at: 'asc' } })];
    return cs.map((c) => {
      const f = figures.get(c.id), l = log.filter((x) => x.customerId === c.id).pop();
      return { id: c.id, number: c.number, name: c.name, phone: c.phone, area: c.area?.name ?? null, bottles: f?.bottles ?? 0, water: f?.water ?? 0, depositDue: f?.depositDue ?? 0, balance: (f?.water ?? 0) + (f?.depositDue ?? 0), deactivatedOn: l ? todayPk(l.at) : null, by: l?.byName ?? null, reason: l?.reason ?? null };
    }).sort((x, y) => (y.deactivatedOn ?? '').localeCompare(x.deactivatedOn ?? ''));
  }

  // ------------------------------------------------------------------ customers table

  async customers(a: Actor, q: { q?: string; areas?: string; statuses?: string; sales?: string; sort?: string; dir?: string; skip?: string; take?: string }) {
    const text = String(q.q ?? '').trim(), list = (s?: string) => String(s ?? '').split(',').filter(Boolean), like = { contains: text, mode: 'insensitive' as const }, digits = text.replace(/\D/g, '');
    const [areas, statuses, sales] = [list(q.areas), list(q.statuses), list(q.sales)];
    if (statuses.some((s) => !(s in CustomerStatus))) throw new BadRequestException('Unknown status.');
    const uuids = sales.filter((s) => s !== 'none');
    if (uuids.some((s) => !/^[0-9a-f-]{36}$/i.test(s))) throw new BadRequestException('Unknown sales person.');
    const where: Prisma.CustomerWhereInput = { AND: [
      canViewAll(a) ? {} : { OR: [{ areaId: null }, { area: { branch: { isMaster: false } } }] },
      areas.length ? { areaId: { in: areas } } : {}, statuses.length ? { status: { in: statuses as CustomerStatus[] } } : {},
      sales.length ? { OR: [{ salesPersonId: { in: uuids } }, ...(sales.includes('none') ? [{ salesPersonId: null }] : [])] } : {},
      text ? { OR: [{ name: like }, { number: like }, { idn: like }, { address: like }, ...(digits ? [{ phone: { contains: digits.replace(/^0/, '') } }] : [])] } : {},
    ] };
    const found = await this.prisma.customer.findMany({ where, include: { area: true, salesPerson: true }, orderBy: { number: 'asc' } });
    const figures = await this.reports.customerFigures(found.map((c) => c.id));
    const points = await this.loyalty.availableAll(found.map((c) => c.id));
    const rows = found.map((c) => {
      const f = figures.get(c.id) ?? { water: 0, bottles: 0, depositDue: 0 };
      return { id: c.id, number: c.number, idn: c.idn, name: c.name, phone: c.phone, address: c.address, status: c.status, joinedOn: fromDbDate(c.joinedOn), area: c.area?.name ?? null, salesPerson: c.salesPerson?.name ?? null, bottles: f.bottles, creditLimit: c.creditLimit, water: f.water, deposit: f.depositDue, total: f.water + f.depositDue, points: points.get(c.id) ?? 0 };
    });
    const key = q.sort as keyof (typeof rows)[number];
    if (rows.length && key && key in rows[0]) rows.sort((x, y) => { const [u, v] = [x[key], y[key]]; return (typeof u === 'number' ? u - (v as number) : String(u ?? '').localeCompare(String(v ?? ''))) * (q.dir === 'desc' ? -1 : 1); });
    const skip = Math.max(0, Number(q.skip) || 0), take = Math.min(20_000, Math.max(1, Number(q.take) || 50));
    return { total: rows.length, owed: sum(rows, (r) => Math.max(0, r.water) + Math.max(0, r.deposit)), rows: rows.slice(skip, skip + take) };
  }
}
