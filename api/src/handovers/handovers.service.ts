import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Handover, Prisma } from '../generated/prisma/client';
import { Role } from '../generated/prisma/enums';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor, canViewAll } from '../common/auth.types';
import { isIsoDate, todayPk, toDbDate } from '../common/dates';
import { lockFor, money } from '../common/lock';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';
import { LedgerService } from '../ledger/ledger.service';
import { ADM, StockItem, StockService } from '../stock/stock.service';

export interface HandoverInput { kind?: 'CASH' | 'STOCK'; toUserId?: string; toAccount?: 'jazz' | 'bank'; tid?: string; amount?: number; toHolder?: string; items?: StockItem[]; note?: string; clientId?: string }
const ACCOUNT = { jazz: 'JazzCash account · 0332 2683353', bank: 'Bank account' } as Record<string, string>;
const OVERDUE_HOURS = 24;

/**
 * Cash or stock handed from one person to another, or cash a branch rep deposited into JazzCash or the bank.
 * It stays with the sender (in transit) until the receiver accepts; only then is it posted, on the day it is accepted.
 * The receiver can reject (with a reason); the sender can cancel while open.
 *
 * Cash:  riders to the admin or owner; the admin to the owner; the owner to the admin, a branch rep, or JazzCash / bank; branch reps to the owner, the admin, another branch rep,
 *        or JazzCash / bank with the transaction ID (the accountant or the owner confirms it arrived).
 * Stock: the owner (Master branch), the admin (his and the riders' stock) and branch reps, to each other.
 */
@Injectable()
export class HandoversService {
  constructor(private prisma: PrismaService, private posting: PostingService, private ledger: LedgerService, private audit: AuditService, private stock: StockService) {}

  private cashRoles(actor: Actor): Role[] { return actor.role === 'OWNER' ? ['ADMIN', 'BRANCH_REP'] : actor.role === 'ADMIN' ? ['OWNER'] : actor.role === 'BRANCH_REP' ? ['ADMIN', 'OWNER', 'BRANCH_REP'] : actor.role === 'RIDER' ? ['ADMIN', 'OWNER'] : []; }

  /** Cash already sent and not accepted yet. */
  async cashInTransit(userId: string, db: Db = this.prisma) {
    return (await db.handover.aggregate({ where: { fromUserId: userId, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0;
  }

  async create(actor: Actor, d: HandoverInput) {
    if (d.clientId) { const dup = await this.prisma.handover.findUnique({ where: { clientId: d.clientId } }); if (dup) return dup; }
    return d.kind === 'STOCK' ? this.sendStock(actor, d) : this.sendCash(actor, d);
  }

  private async sendCash(actor: Actor, d: HandoverInput) {
    const amount = d.amount ?? 0;
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('Enter the amount in whole rupees.');
    const roles = this.cashRoles(actor);
    if (!roles.length) throw new ForbiddenException('Your role does not hand over cash.');
    let to = null as { id: string; name: string } | null, tid: string | null = null;
    if (d.toAccount) {
      if (actor.role !== 'BRANCH_REP' && actor.role !== 'OWNER') throw new BadRequestException('Only branch reps and the owner deposit cash this way.');
      tid = String(d.tid || '').trim();
      if (tid.length < 3) throw new BadRequestException(d.toAccount === 'bank' ? 'Enter the bank deposit reference.' : 'Enter the JazzCash transaction ID (TID).');
    } else {
      const u = d.toUserId ? await this.prisma.user.findUnique({ where: { id: d.toUserId } }) : null;
      if (!u || !u.active || u.id === actor.id) throw new BadRequestException('Pick who receives the cash.');
      if (!roles.includes(u.role)) throw new BadRequestException('Cash can be handed over to ' + (actor.role === 'OWNER' ? 'the admin or a branch rep.' : actor.role === 'ADMIN' ? 'the owner.' : actor.role === 'RIDER' ? 'the admin or the owner.' : 'the owner, the admin or another branch rep.'));
      to = u;
    }
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'cash:' + actor.id);
      const free = (await this.ledger.balance('cash:' + actor.id, undefined, db)) - (await this.cashInTransit(actor.id, db));
      if (amount > free) throw new BadRequestException(`Only PKR ${free} cash is free to hand over.`);
      const h = await db.handover.create({ data: { fromUserId: actor.id, toUserId: to?.id ?? null, toAccount: to ? null : d.toAccount, tid, amount, note: d.note?.trim() || null, clientId: d.clientId ?? null } });
      await this.audit.log(actor, 'Handover sent', `${h.ref} · ${money(amount)} to ${to?.name ?? ACCOUNT[d.toAccount!] + ' · ' + tid}`, null, {}, db);
      return h;
    });
  }

  private async sendStock(actor: Actor, d: HandoverInput) {
    const from = await this.stock.holderOf(actor);
    if (!from) throw new ForbiddenException('You do not hold stock.');
    const place = (await this.stock.places()).find((p) => p.holder === d.toHolder);
    if (!place || place.holder === from) throw new BadRequestException('Pick who receives the stock.');
    const items = await this.stock.checkItems(d.items ?? []);
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'stock:' + from);
      await this.stock.requireFree(from, items, db);
      const h = await db.handover.create({ data: { kind: 'STOCK', fromUserId: actor.id, fromHolder: from, toHolder: place.holder, items: items as unknown as Prisma.InputJsonValue, amount: 0, note: d.note?.trim() || null, clientId: d.clientId ?? null } });
      await this.audit.log(actor, 'Handover sent', `${h.ref} · ${this.stock.text(items)} to ${place.name}`, null, {}, db);
      return h;
    });
  }

  /** People this user can hand cash to (used by the rider app and the admin). */
  async receivers(actor: Actor) {
    const us = await this.prisma.user.findMany({ where: { active: true, role: { in: this.cashRoles(actor) }, id: { not: actor.id } }, orderBy: { role: 'asc' } });
    return us.map((u) => ({ id: u.id, name: u.name, role: u.role }));
  }

  /** Everyone and everything this user can hand cash or stock to. */
  async parties(actor: Actor) {
    const us = await this.prisma.user.findMany({ where: { active: true, role: { in: this.cashRoles(actor) }, id: { not: actor.id } }, include: { branch: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }] });
    const own = await this.stock.holderOf(actor), office = actor.role === 'OWNER' || actor.role === 'ADMIN';
    const riders = office ? await this.prisma.user.findMany({ where: { role: 'RIDER', active: true }, include: { branch: true }, orderBy: { name: 'asc' } }) : [];
    const free = async (id: string) => (await this.ledger.balance('cash:' + id)) - (await this.cashInTransit(id));
    return {
      free: office ? await free(actor.id) : undefined,
      riders: office ? await Promise.all(riders.filter((r) => actor.role === 'OWNER' || !r.branch?.isMaster).map(async (r) => ({ id: r.id, name: r.name, free: await free(r.id) }))) : undefined,
      cash: us.map((u) => ({ id: u.id, name: u.name, role: u.role, branch: u.role === 'BRANCH_REP' ? u.branch?.name ?? null : null })),
      accounts: actor.role === 'BRANCH_REP' || actor.role === 'OWNER' ? Object.entries(ACCOUNT).map(([id, name]) => ({ id, name })) : [],
      stock: own ? (await this.stock.places()).filter((p) => p.holder !== own) : [],
    };
  }

  /** Who confirms: the person or stock holder receiving it; for JazzCash and bank the accountant. The owner can settle any but his own. */
  private canSettle(h: Handover, a: Actor) {
    if (h.fromUserId === a.id) return false;
    if (a.role === 'OWNER') return true;
    if (h.kind === 'STOCK') return a.role === 'ADMIN' ? h.toHolder === ADM : a.role === 'BRANCH_REP' && h.toHolder === a.branchId;
    return h.toAccount ? a.role === 'ACCOUNTANT' : h.toUserId === a.id;
  }

  /** The handovers this person sent or receives (the owner and the admin: all). */
  where(a: Actor): Prisma.HandoverWhereInput {
    if (canViewAll(a)) return {};
    if (a.role === 'ACCOUNTANT') return { toAccount: { not: null } };
    const holder = a.role === 'BRANCH_REP' ? a.branchId : null;
    return { OR: [{ fromUserId: a.id }, { toUserId: a.id }, ...(holder ? [{ toHolder: holder }, { fromHolder: holder }] : [])] };
  }

  /** By default the latest 200; with dates (Pakistan days, by when it was sent) everything in that period, plus what is still waiting. */
  async list(actor: Actor, q: { status?: string; from?: string; to?: string }) {
    for (const d of [q.from, q.to]) if (d && !isIsoDate(d)) throw new BadRequestException('Dates must be YYYY-MM-DD.');
    const sent = { gte: q.from ? new Date(q.from + 'T00:00:00+05:00') : undefined, lte: q.to ? new Date(q.to + 'T23:59:59.999+05:00') : undefined };
    const rows = await this.prisma.handover.findMany({ where: { AND: [q.status ? { status: q.status as any } : {}, q.from || q.to ? { OR: [{ createdAt: sent }, { status: 'OPEN' }] } : {}, this.where(actor)] }, orderBy: { createdAt: 'desc' }, take: q.from || q.to ? 2000 : 200 });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId].filter(Boolean) as string[]))] } } });
    const places = new Map((await this.stock.places()).map((p) => [p.holder, p.person && !p.master ? `${p.person} · ${p.name}` : p.name]));
    const name = (id: string | null) => users.find((u) => u.id === id)?.name ?? '';
    return rows.map((r) => {
      const age = Math.round((Date.now() - r.createdAt.getTime()) / 36e5 * 10) / 10, items = (r.items ?? []) as unknown as (StockItem & { name: string })[];
      return { ...r, items, what: r.kind === 'STOCK' ? this.stock.text(items) : money(r.amount), from: name(r.fromUserId), to: r.toHolder ? places.get(r.toHolder) ?? r.toHolder : r.toAccount ? ACCOUNT[r.toAccount] : name(r.toUserId),
        mine: r.fromUserId === actor.id, ageHours: age, overdue: r.status === 'OPEN' && age >= OVERDUE_HOURS, canAccept: r.status === 'OPEN' && this.canSettle(r, actor), canCancel: r.status === 'OPEN' && r.fromUserId === actor.id };
    });
  }

  async accept(actor: Actor, id: string) {
    const h = await this.open(id);
    if (!this.canSettle(h, actor)) throw new ForbiddenException('Only the receiver accepts.');
    const date = todayPk();
    // a rep can still receive after closing his day: the entry is then locked with the admin's day instead of his
    const closed = actor.role === 'BRANCH_REP' && !!(await this.prisma.dayClose.findFirst({ where: { role: 'rep:' + actor.id, date: toDbDate(date), reopenedAt: null } }));
    return this.prisma.$transaction((db) => this.post(db, actor, h, date, closed ? 'admin' : undefined, 'Handover accepted'));
  }

  /** The admin or owner takes a rider's cash in person: he counted it, so it is posted at once. */
  async collect(actor: Actor, d: { riderId: string; amount: number; note?: string }) {
    const r = await this.prisma.user.findUnique({ where: { id: d.riderId }, include: { branch: true } });
    if (!r || r.role !== 'RIDER' || (actor.role !== 'OWNER' && r.branch?.isMaster)) throw new BadRequestException('Pick the rider.');
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'cash:' + r.id);
      const free = (await this.ledger.balance('cash:' + r.id, undefined, db)) - (await this.cashInTransit(r.id, db));
      if (d.amount > free) throw new BadRequestException(`${r.name} has only ${money(Math.max(0, free))} to hand over.`);
      const h = await db.handover.create({ data: { fromUserId: r.id, toUserId: actor.id, amount: d.amount, note: d.note?.trim() || null } });
      return this.post(db, actor, h, todayPk(), undefined, 'Cash collected from a rider');
    });
  }

  /** Settles an open handover as accepted and posts it. */
  private async post(db: Db, actor: Actor, h: Handover, date: string, lockRole: string | undefined, action: string) {
    await this.settle(db, actor, h, { status: 'ACCEPTED' });
    const base = { postingDate: date, note: `${h.ref} accepted`, lockRole };
    let txId: string;
    if (h.kind === 'STOCK') {
      const items = h.items as unknown as (StockItem & { name: string })[];
      const { tx } = await this.posting.postWith(db, actor, { ...base, type: 'stockHandover', note: `${h.ref} · ${this.stock.text(items)}`, data: { handover: h.ref, from: h.fromHolder, to: h.toHolder }, lines: [], allowNoLines: true });
      await this.stock.move(db, tx.id, date, h.fromHolder!, items, -1);
      await this.stock.move(db, tx.id, date, h.toHolder!, items, 1);
      txId = tx.id;
    } else {
      const { tx } = await this.posting.postWith(db, actor, { ...base, type: 'handover', amount: h.amount, data: { handover: h.ref, tid: h.tid ?? undefined, from: h.fromUserId, to: h.toUserId ?? h.toAccount },
        lines: [{ account: h.toAccount ?? 'cash:' + h.toUserId, debit: h.amount }, { account: 'cash:' + h.fromUserId, credit: h.amount }] });
      txId = tx.id;
    }
    await this.audit.log(actor, action, this.label(h), null, {}, db);
    return db.handover.update({ where: { id: h.id }, data: { transactionId: txId } });
  }

  async reject(actor: Actor, id: string, reason: string) {
    const h = await this.open(id);
    if (!this.canSettle(h, actor)) throw new ForbiddenException('Only the receiver rejects.');
    if (String(reason || '').trim().length < 5) throw new BadRequestException('Write the reason (a few words).');
    return this.prisma.$transaction(async (db) => {
      await this.settle(db, actor, h, { status: 'REJECTED', reason: reason.trim() });
      await this.audit.log(actor, 'Handover rejected', this.label(h), reason, {}, db);
      return db.handover.findUniqueOrThrow({ where: { id } });
    });
  }

  async cancel(actor: Actor, id: string) {
    const h = await this.open(id);
    if (h.fromUserId !== actor.id) throw new ForbiddenException('Only the sender cancels.');
    return this.prisma.$transaction(async (db) => {
      await this.settle(db, actor, h, { status: 'CANCELLED' });
      await this.audit.log(actor, 'Handover cancelled', this.label(h), null, {}, db);
      return db.handover.findUniqueOrThrow({ where: { id } });
    });
  }

  private label(h: Handover) { return `${h.ref} · ${h.kind === 'STOCK' ? this.stock.text(h.items as any) : money(h.amount)}`; }

  /** Settles it once: if someone else settled it a moment ago, nothing is posted twice. */
  private async settle(db: Db, actor: Actor, h: Handover, data: Prisma.HandoverUpdateManyMutationInput) {
    const { count } = await db.handover.updateMany({ where: { id: h.id, status: 'OPEN' }, data: { ...data, settledAt: new Date(), settledById: actor.id } });
    if (!count) throw new BadRequestException(`${h.ref} is already settled.`);
  }

  private async open(id: string) {
    const h = await this.prisma.handover.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Handover not found.');
    if (h.status !== 'OPEN') throw new BadRequestException(`${h.ref} is already ${h.status.toLowerCase()}.`);
    return h;
  }
}
