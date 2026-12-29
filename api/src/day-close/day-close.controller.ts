import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor, canViewAll, closeRoleFor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PostingService } from '../ledger/posting.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { HandoversService } from '../handovers/handovers.service';
import { StockService } from '../stock/stock.service';
import { ReportsService } from '../reports/reports.service';
import { litresText } from '../common/lock';
import { ManagementService } from '../reports/management.service';

const ACCOUNTS = [['jazz', 'JazzCash'], ['bank', 'Bank']];

class CloseDto { @Matches(/^\d{4}-\d{2}-\d{2}$/) date: string; @IsOptional() @IsObject() counts?: Record<string, unknown>; }
class ReopenDto { @IsString() role: string; @Matches(/^\d{4}-\d{2}-\d{2}$/) date: string; @IsString() @MinLength(5) reason: string; }

/**
 * Day close. Each role closes its own day; closing locks every entry with that lock role and posting date
 * (PostgreSQL refuses changes). Only the owner reopens, with a reason kept in the audit log.
 * `overview` shows what is still to do; `close` refuses for the same reasons.
 */
@ApiTags('day close') @ApiBearerAuth()
@Controller('day-close')
export class DayCloseController {
  constructor(private prisma: PrismaService, private audit: AuditService, private ledger: LedgerService, private posting: PostingService, private deliveries: DeliveriesService, private handovers: HandoversService, private stock: StockService, private reports: ReportsService, private management: ManagementService) {}

  private async roles(): Promise<{ role: string; name: string; who?: string; branchId?: string | null }[]> {
    const reps = await this.prisma.user.findMany({ where: { role: 'BRANCH_REP', active: true }, include: { branch: true } });
    const staff = await this.prisma.user.findMany({ where: { role: { in: ['OWNER', 'ADMIN', 'ACCOUNTANT'] }, active: true }, orderBy: { createdAt: 'asc' } });
    const who = (role: string) => staff.filter((u) => u.role === role).map((u) => u.name).join(', ');
    return [{ role: 'owner', name: 'Owner', who: who('OWNER') }, { role: 'admin', name: 'Admin', who: who('ADMIN') }, { role: 'accountant', name: 'Accountant', who: who('ACCOUNTANT') }, ...reps.map((r) => ({ role: 'rep:' + r.id, who: r.name, branchId: r.branch?.isMaster ? null : r.branchId, name: `Branch rep ${r.name}${r.branch ? ' (' + r.branch.name + ')' : ''}` }))];
  }

  @Get('status') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP')
  async status(@CurrentActor() a: Actor, @Query('date') date?: string) {
    const d = date && isIsoDate(date) ? date : todayPk();
    const mine = closeRoleFor(a);
    const all = await this.roles();
    const visible = a.role === 'OWNER' || a.role === 'ADMIN' ? all : all.filter((r) => r.role === mine);
    const rows = [];
    for (const r of visible) {
      const last = await this.prisma.dayClose.findFirst({ where: { role: r.role, date: toDbDate(d) }, orderBy: { closedAt: 'desc' } });
      rows.push({ role: r.role, name: r.name, closed: !!last && !last.reopenedAt, closedAt: last?.closedAt ?? null, reopenedAt: last?.reopenedAt ?? null, reopenReason: last?.reopenReason ?? null, mine: r.role === mine,
        counts: last && !last.reopenedAt && (r.role === mine || canViewAll(a) || r.role.startsWith('rep:')) ? last.counts : null });
    }
    return { date: d, rows };
  }

  /** Reps with entries that day who have not closed it. (A rep who did not work has nothing to close.) */
  private async repsOpen(date: string) {
    const reps = (await this.roles()).filter((r) => r.role.startsWith('rep:') && r.branchId);
    const out = [];
    for (const r of reps) {
      const closed = !!(await this.prisma.dayClose.findFirst({ where: { role: r.role, date: toDbDate(date), reopenedAt: null } }));
      const entries = closed ? 0 : await this.prisma.transaction.count({ where: { lockRole: r.role, postingDate: toDbDate(date) } });
      out.push({ ...r, closed, entries });
    }
    return out;
  }

  /** What each count should come to: cash not yet sent to anyone, and the bottles this person looks after. */
  private async toCount(a: Actor) {
    const holder = await this.stock.holderOf(a), free = holder ? await this.stock.free(holder) : {};
    return { cash: (await this.ledger.balance('cash:' + a.id)) - (await this.handovers.cashInTransit(a.id)), stock: holder ? (await this.stock.products()).map((p) => ({ id: p.id, name: p.name, expected: free[p.id] ?? 0 })) : [] };
  }

  /** JazzCash and bank as per the books at the end of a day. */
  private books(date: string) { return Promise.all(ACCOUNTS.map(async ([key, name]) => ({ key, name, money: true, expected: await this.ledger.balance(key, date) }))); }

  /** Every person and account with what they held and the state of the close that covers them. */
  private async everyone(a: Actor, date: string, today: string, rows: any[], lastOf: (r: string) => unknown) {
    const h = await this.management.holdings(a, true, date < today ? date : undefined);
    const accountants = await this.prisma.user.findMany({ where: { role: 'ACCOUNTANT', active: true }, orderBy: { name: 'asc' } });
    const seen = new Set<string>();
    const cover = (role: string | null) => {
      const r = rows.find((x) => x.role === role);
      if (!r) return null;
      const first = !seen.has(r.role); seen.add(r.role); // several people share one close: its details and Reopen are on the first
      return { ...r, first, last: lastOf(r.role) };
    };
    const row = (x: (typeof h.holders)[number]) => ({ ...x, close: cover(x.role === 'OWNER' ? 'owner' : x.role === 'ADMIN' ? 'admin' : x.role === 'BRANCH_REP' ? 'rep:' + x.userId : x.role === 'RIDER' ? 'admin' : null), withAdmin: x.role === 'RIDER' });
    const people = h.holders.filter((x) => x.userId), rest = h.holders.filter((x) => !x.userId), office = people.filter((x) => x.role === 'OWNER' || x.role === 'ADMIN');
    const blank = { code: null, branch: null, cash: null, transit: 0, stock: null, stockNote: null, withAdmin: false };
    const staff = office.map(row);
    const acc = accountants.length ? accountants.map((u) => ({ ...blank, userId: u.id, name: u.name, role: 'ACCOUNTANT', close: cover('accountant') })) : [{ ...blank, userId: null, name: 'Nobody yet', role: 'ACCOUNTANT', close: cover('accountant') }];
    const none = office.some((x) => x.role === 'ADMIN') ? [] : [{ ...blank, userId: null, name: 'Nobody yet', role: 'ADMIN', close: cover('admin') }];
    return { past: date < today, products: h.products, rows: [...staff, ...none, ...acc, ...people.filter((x) => !office.includes(x)).map(row), ...rest.map(row)], inTransit: h.inTransit, total: h.total };
  }

  /** The day close screen of the owner, admin and accountant: counts, checks, stops not delivered and everyone else's state. */
  @Get('overview') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT')
  async overview(@CurrentActor() a: Actor, @Query('date') date?: string) {
    const today = todayPk(), d = date && isIsoDate(date) && date <= today ? date : today, role = closeRoleFor(a)!;
    const [st, last] = [await this.status(a, d), await this.prisma.dayClose.findMany({ where: { reopenedAt: null }, orderBy: [{ date: 'desc' }], distinct: ['role'] })];
    const lastOf = (r: string) => { const x = last.find((c) => c.role === r); return x ? { date: fromDbDate(x.date), at: x.closedAt } : null; };
    const roles = await this.roles(), who = (r: string) => roles.find((x) => x.role === r)?.who ?? '';
    const checks: { key: string; label: string; state: string; ok: boolean }[] = [];
    let undelivered: any[] = [], explained: any[] = [];
    if (role === 'admin') {
      const at = toDbDate(d), n = (c: number, none: string, some: string) => (c ? `${c} ${some}` : none);
      const [transit, returns, noqr, route, reps] = await Promise.all([this.prisma.handover.count({ where: { status: 'OPEN' } }), this.prisma.bottleMove.count({ where: { status: 'PENDING', postingDate: { lte: at } } }), this.deliveries.unallocated(d), this.deliveries.route(a, d), this.repsOpen(d)]);
      const row = (s: any) => ({ customer: s.customer, kind: s.kind, offDay: s.offDay, reason: s.notDeliveredReason });
      undelivered = route.stops.filter((s) => s.status === 'pending').map(row); explained = route.stops.filter((s) => s.status === 'not-delivered').map(row);
      const riders = (await this.handovers.parties(a)).riders ?? [];
      checks.push(
        { key: 'transit', label: 'Handovers in transit', state: `${transit} open · information only`, ok: true },
        { key: 'noqr', label: 'No-QR sales allocated', state: n(noqr.length, 'All allocated', 'waiting in Approvals'), ok: !noqr.length },
        { key: 'returns', label: 'Bottle returns approved', state: n(returns, 'None waiting', 'waiting in Approvals'), ok: !returns },
        ...reps.map((r) => ({ key: r.role, label: `${r.who} closed ${r.name.replace(/^.*\(|\)$/g, '')}`, state: r.closed ? 'Closed' : r.entries ? 'Not closed yet' : 'No entries that day', ok: r.closed || !r.entries })),
        { key: 'riders', label: 'Cash held by riders', state: (riders.filter((r) => r.free).map((r) => `${r.name} PKR ${r.free.toLocaleString('en-US')}`).join(' · ') || 'None') + ' · stays with them until collected', ok: true },
        { key: 'undelivered', label: 'Undelivered stops explained', state: n(undelivered.length, 'All explained', 'still need a reason'), ok: !undelivered.length });
    }
    const own = role === 'accountant' ? null : await this.toCount(a);
    const counts = role === 'accountant'
      ? await this.books(d)
      : d === today ? [{ key: 'cash', name: 'Cash', money: true, expected: own!.cash }, ...own!.stock.map((s) => ({ key: s.id, name: s.name, money: false, expected: s.expected }))] : []; // only today's cash and bottles can still be counted
    return { date: d, today, role, last: lastOf(role), mine: st.rows.find((r) => r.mine) ?? null, others: role === 'accountant' ? [] : st.rows.filter((r) => !r.mine).map((r) => ({ ...r, who: who(r.role), last: lastOf(r.role) })), checks, undelivered, explained, counts,
      accounts: role === 'owner' ? await this.books(d) : [], // optional for the owner
      everyone: canViewAll(a) ? await this.everyone(a, d, today, st.rows, lastOf) : null };
  }

  @Post() @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP')
  async close(@CurrentActor() a: Actor, @Body() d: CloseDto) {
    const role = closeRoleFor(a);
    if (!role) throw new ForbiddenException('Riders have no day close.');
    if (d.date > todayPk()) throw new BadRequestException('You cannot close a future day.');
    const open = await this.prisma.dayClose.findFirst({ where: { role, date: toDbDate(d.date), reopenedAt: null } });
    if (open) throw new BadRequestException('Already closed.');
    if (role === 'admin') {
      // the admin can't close while bottle returns wait for approval or no-QR sales are unallocated
      const returns = await this.prisma.bottleMove.count({ where: { status: 'PENDING', postingDate: { lte: toDbDate(d.date) } } });
      if (returns) throw new BadRequestException(`${returns} bottle return${returns > 1 ? 's need' : ' needs'} owner or admin approval before the day can close.`);
      const noqr = (await this.prisma.transaction.findMany({ where: { type: 'noqrSale', postingDate: { lte: toDbDate(d.date) } } })).filter((t: any) => !t.data?.allocatedTo).length;
      if (noqr) throw new BadRequestException(`${noqr} no-QR sale${noqr > 1 ? 's are' : ' is'} not allocated to a customer yet.`);
      const pending = (await this.deliveries.route(a, d.date)).stops.filter((s) => s.status === 'pending');
      if (pending.length) throw new BadRequestException(`${pending.length} planned stop${pending.length > 1 ? 's were' : ' was'} not delivered. Record the reason for each before closing.`);
      const reps = (await this.repsOpen(d.date)).filter((r) => !r.closed && r.entries);
      if (reps.length) throw new BadRequestException(`${reps.map((r) => r.who).join(' and ')} ${reps.length > 1 ? 'have' : 'has'} not closed the day yet.`);
    }
    let shortage: { code: string; diff: number } | null = null, counts: Record<string, unknown> = d.counts ?? {};
    // JazzCash and bank must match their statements 100%. The accountant always enters both; the owner may.
    const accounts: Record<string, { name: string; expected: number; counted: number }> = {};
    if (role === 'accountant' || role === 'owner') {
      const off = [];
      for (const { key, name, expected: book } of await this.books(d.date)) {
        const v = d.counts?.[key];
        if (role === 'owner' && v == null) continue;
        if (typeof v !== 'number') throw new BadRequestException(`Enter the ${key === 'jazz' ? 'JazzCash' : 'bank'} statement balance.`);
        if (v !== book) off.push(`${name} is PKR ${book} in the books but PKR ${v} on the statement`);
        accounts[key] = { name, expected: book, counted: v };
      }
      if (off.length) throw new BadRequestException(off.join('; ') + '. Post or correct the missing entries first.');
      if (role === 'accountant') counts = { ...d.counts, accounts };
    }
    if ((role === 'owner' || role === 'admin') && d.date === todayPk() && d.counts) {
      // what he counted: a cash difference goes to the shortage register, bottle differences are recorded for the owner
      const own = await this.toCount(a), whole = (v: unknown, what: string) => { if (!Number.isInteger(v) || (v as number) < 0) throw new BadRequestException(`Count the ${what} and enter it.`); return v as number; };
      const given = d.counts as { cash?: unknown; stock?: Record<string, unknown> };
      if (given.cash != null) { const v = whole(given.cash, 'cash'); if (v !== own.cash) shortage = { code: 'cash:' + a.id, diff: v - own.cash }; counts = { cash: v, cashExpected: own.cash }; }
      if (given.stock) counts = { ...counts, stock: Object.fromEntries(own.stock.map((p) => [p.id, { name: p.name, expected: p.expected, counted: whole(given.stock![p.id], p.name) }])) };
    }
    if (role === 'owner' && Object.keys(accounts).length) counts = { ...counts, accounts };
    if (role.startsWith('rep:')) {
      // the rep counts his cash; a difference goes to the shortage register
      const v = d.counts?.cash;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new BadRequestException('Count your cash and enter it.');
      // cash already sent and not accepted yet is no longer in his drawer
      const book = (await this.ledger.balance('cash:' + a.id)) - (await this.handovers.cashInTransit(a.id));
      if (v !== book) shortage = { code: 'cash:' + a.id, diff: v - book };
      counts = { cash: v, cashExpected: book, ...(await this.repCounts(a, d.date, d.counts ?? {})) };
    }
    if (shortage) {
      const s = shortage;
      await this.posting.post(a, { type: 'shortage', postingDate: d.date, amount: Math.abs(s.diff), note: s.diff < 0 ? 'Cash short at day close' : 'Cash over at day close', data: { counted: d.counts?.cash },
        lines: s.diff < 0 ? [{ account: 'exp:shortage', debit: -s.diff }, { account: s.code, credit: -s.diff }] : [{ account: s.code, debit: s.diff }, { account: 'exp:shortage', credit: s.diff }] });
    }
    const c = await this.prisma.$transaction(async (db) => {
      const c = await db.dayClose.create({ data: { role, date: toDbDate(d.date), closedById: a.id, counts: counts as any } });
      await this.audit.log(a, 'Day closed', `${role} · ${d.date}`, null, counts, db);
      if (role === 'admin') {
        // customers are alerted about missed deliveries only once the admin closes the day
        const toAlert = await db.visit.findMany({ where: { date: toDbDate(d.date), notifiedAt: null, code: { in: ['not-home', 'not-needed'] } } });
        for (const v of toAlert) await db.notification.create({ data: { customerId: v.customerId, kind: 'alert', text: v.code === 'not-home' ? 'Our rider came to deliver today but you were not at home. Call us or book an off-day delivery if you need water.' : 'No delivery today: you told us you did not need water. We will come on your next delivery day.' } });
        await db.visit.updateMany({ where: { id: { in: toAlert.map((v) => v.id) } }, data: { notifiedAt: new Date() } });
        const missed = await db.visit.findMany({ where: { date: toDbDate(d.date), offDayBookingId: { not: null } } });
        for (const v of missed) await db.offDayBooking.updateMany({ where: { id: v.offDayBookingId!, status: 'BOOKED' }, data: { status: 'NOT_DELIVERED' } });
      }
      return c;
    });
    return { role, date: fromDbDate(c.date), closedAt: c.closedAt, shortage: shortage?.diff ?? 0 };
  }

  /**
   * The rep's stock count and closing meter. Stock differences are recorded for the owner, who corrects the stock if needed.
   * The meter is compared with the litres sold: a difference above the branch's accepted percentage needs a reason.
   */
  private async repCounts(a: Actor, date: string, given: Record<string, any>) {
    const b = a.branchId ? await this.prisma.branch.findUnique({ where: { id: a.branchId } }) : null;
    if (!b) return {};
    const have = await this.stock.free(b.id), stock: Record<string, { name: string; expected: number; counted: number }> = {};
    for (const p of (await this.stock.products()).filter((x) => x.countAtClose)) {
      const expected = have[p.id] ?? 0, v = given.stock?.[p.id] ?? (expected ? null : 0);
      if (!Number.isInteger(v) || v < 0) throw new BadRequestException(`Count the ${p.name} stock and enter it.`);
      stock[p.id] = { name: p.name, expected, counted: v };
    }
    if (!b.hasMeter) return { stock };
    const v = given.meter, m = await this.reports.meterDay(b, date), why = String(given.meterReason ?? '').trim();
    if (!Number.isInteger(v) || v < 0) throw new BadRequestException('Read the water meter and enter it.');
    if (v < m.lowest) throw new BadRequestException(`The reading cannot be lower than the previous one (${litresText(m.lowest)}).`);
    const diff = v - m.open - m.sold, over = Math.abs(diff) > m.allowed;
    if (over && why.length < 5) throw new BadRequestException(`Meter difference ${diff > 0 ? '+' : '−'}${litresText(Math.abs(diff))} is more than the accepted ${litresText(m.allowed)} (${m.pct}%). Write the reason to close the day.`);
    await this.reports.addMeterReading(a, { branchId: b.id, date, reading: v, note: over ? why : undefined });
    return { stock, meter: { reading: v, open: m.open, sold: m.sold, diff, allowed: m.allowed, pct: m.pct, reason: over ? why : null } };
  }

  @Post('reopen') @Roles('OWNER')
  async reopen(@CurrentActor() a: Actor, @Body() d: ReopenDto) {
    const c = await this.prisma.dayClose.findFirst({ where: { role: d.role, date: toDbDate(d.date), reopenedAt: null } });
    if (!c) throw new BadRequestException('That day is not closed.');
    await this.prisma.$transaction(async (db) => {
      await db.dayClose.update({ where: { id: c.id }, data: { reopenedAt: new Date(), reopenedById: a.id, reopenReason: d.reason.trim() } });
      await this.audit.log(a, 'Day reopened', `${d.role} · ${d.date}`, d.reason.trim(), {}, db);
    });
    return { ok: true };
  }
}
