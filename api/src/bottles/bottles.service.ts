import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PricingService } from '../setup/pricing.service';
import { LedgerService } from '../ledger/ledger.service';
import { NotifyService } from '../notify/notify.service';
import { lockFor } from '../common/lock';

/** One customer's bottle return decisions and water settlements wait for each other. */
export const customerLock = (customerId: string) => 'customer:' + customerId;

/** What a water settlement adds to a return decision, inside the same database transaction. */
export interface WithDecision { before: (db: Db, customerId: string) => Promise<unknown>; after: (db: Db, customerId: string, qty: number) => Promise<unknown> }

/** The most of a refundable deposit that can pay the water bill. `held` is already asked for in moves waiting for the owner. */
export const settleMax = (water: number, due: number, held = 0) => Math.max(0, Math.min(water - held, -due - held));

type Move = { id: string; postingDate: Date; createdAt: Date; kind: string; qty: number; approvedQty: number | null; depositRelease: number | null; status: string; transactionId: string | null; note: string | null };

/** How many bottles a move changes for the customer: pending and rejected returns change nothing until decided. */
export function effectiveQty(m: Pick<Move, 'qty' | 'approvedQty' | 'status'>): number {
  if (m.status !== 'POSTED') return 0;
  return m.approvedQty != null ? -Math.abs(m.approvedQty) : m.qty;
}

/** Walks one customer's moves (oldest first): bottles with him and the deposit they need, each at the rate of the day it went out. */
export function walkMoves(moves: Move[], rate: (day: string) => number) {
  const stack: { q: number; r: number }[] = [];
  let extra = 0, bottles = 0;
  const need = () => stack.reduce((s, x) => s + x.q * x.r, 0) + extra;
  const steps: { move: Move; change: number; bottles: number; needBefore: number; needAfter: number }[] = [];
  for (const m of moves) {
    const n = effectiveQty(m), before = need();
    if (n > 0) stack.push({ q: n, r: rate(fromDbDate(m.postingDate)!) });
    if (n < 0) { let k = -n; while (k > 0 && stack.length) { const top = stack[stack.length - 1]; const t = Math.min(k, top.q); top.q -= t; k -= t; if (!top.q) stack.pop(); } }
    if (n < 0 && m.depositRelease != null) extra += (before - need()) - m.depositRelease; // released by the bottles vs posted by the decision
    bottles += n;
    steps.push({ move: m, change: n, bottles, needBefore: before, needAfter: need() });
  }
  return { bottles, needed: need(), steps };
}

/**
 * Bottles with a customer and the deposit they need.
 * Each bottle carries the customer's deposit rate (product DEP) of the day it went out; a bottle back releases the newest first,
 * so a rate change never reprices bottles already out. An approved return may post a different deposit amount than the bottles
 * carried (the owner/admin's choice); the difference stays in "deposit needed" until the owner adjusts it.
 */
@Injectable()
export class BottlesService {
  constructor(private prisma: PrismaService, private pricing: PricingService, private ledger: LedgerService, private audit: AuditService, private notify: NotifyService) {}

  async moves(customerId: string, db: Db = this.prisma): Promise<Move[]> {
    return db.bottleMove.findMany({ where: { customerId }, orderBy: [{ postingDate: 'asc' }, { createdAt: 'asc' }] }) as any;
  }

  /** Walks the moves. `simulate` replaces one move's outcome (used to preview a decision). */
  async walk(customerId: string, db: Db = this.prisma, simulate?: { moveId: string; approvedQty: number; depositRelease: number | null }) {
    const all = await this.moves(customerId, db);
    const moves = all.map((m) => simulate && simulate.moveId === m.id ? { ...m, status: simulate.approvedQty > 0 ? 'POSTED' : 'REJECTED', approvedQty: simulate.approvedQty, depositRelease: simulate.depositRelease } : m);
    const rates: Record<string, number> = {};
    for (const m of moves) if (effectiveQty(m) > 0) { const k = fromDbDate(m.postingDate)!; rates[k] ??= (await this.pricing.customerPrices(customerId, k, db)).DEP ?? 0; }
    const w = walkMoves(moves, (d) => rates[d] ?? 0);
    return { ...w, steps: w.steps.map((s, i) => ({ ...s, move: all[i] })) };
  }

  /** Bottles and deposit needed for many customers at once (lists and totals): the same walk, with everything read in four queries. */
  async walkAll(customerIds?: string[]) {
    const of = customerIds ? { customerId: { in: customerIds } } : {};
    const [moves, own, areaRates, customers] = await Promise.all([
      this.prisma.bottleMove.findMany({ where: of, orderBy: [{ postingDate: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.customerPrice.findMany({ where: { ...of, productId: 'DEP' }, orderBy: { effectiveFrom: 'asc' } }),
      this.prisma.areaPrice.findMany({ where: { productId: 'DEP' }, orderBy: { effectiveFrom: 'asc' } }),
      this.prisma.customer.findMany({ where: customerIds ? { id: { in: customerIds } } : {}, select: { id: true, areaId: true } }),
    ]);
    const group = <T,>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) (m.get(key(r)) ?? m.set(key(r), []).get(key(r))!).push(r); return m; };
    const byCustomer = group(moves, (m) => m.customerId), ownBy = group(own, (r) => r.customerId), areaBy = group(areaRates, (r) => r.areaId);
    const on = (rows: { price: number; effectiveFrom: Date }[] | undefined, day: string) => rows?.filter((r) => fromDbDate(r.effectiveFrom)! <= day).pop()?.price;
    return new Map(customers.map((c) => {
      const w = walkMoves((byCustomer.get(c.id) ?? []) as any, (day) => on(ownBy.get(c.id), day) ?? on(areaBy.get(c.areaId ?? ''), day) ?? 0);
      return [c.id, { bottles: w.bottles, needed: w.needed }] as const;
    }));
  }

  /** Deposit paid = credits on the customer's deposit account (it is a liability: Cyan Bay holds the money). */
  async paid(customerId: string) {
    return -(await this.ledger.balance('dep:' + customerId));
  }

  async summary(customerId: string, db: Db = this.prisma) {
    const w = await this.walk(customerId, db);
    const dep = await db.account.findUnique({ where: { code: 'dep:' + customerId } });
    const agg = dep ? await db.transactionLine.aggregate({ where: { accountId: dep.id }, _sum: { debit: true, credit: true } }) : null;
    const paid = agg ? (agg._sum.credit ?? 0) - (agg._sum.debit ?? 0) : 0;
    return { bottles: w.bottles, needed: w.needed, paid, due: w.needed - paid }; // due < 0: refundable
  }

  /** Bottles and deposit statement: only lines that changed the bottles or the deposit (a full-for-empty swap is left out for customers). */
  async statement(actor: Actor, customerId: string) {
    if (actor.kind === 'customer' && actor.id !== customerId) throw new ForbiddenException();
    const c = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!c) throw new NotFoundException('Customer not found.');
    const w = await this.walk(customerId);
    const dep = await this.prisma.account.findUnique({ where: { code: 'dep:' + customerId } });
    const lines = dep ? await this.prisma.transactionLine.findMany({ where: { accountId: dep.id }, include: { transaction: true } }) : [];
    const staff = actor.kind === 'staff';
    const rows: any[] = [];
    for (const s of w.steps) {
      const m = s.move;
      if (!staff && m.status !== 'POSTED') continue;
      if (!staff && s.change === 0) continue;
      rows.push({ at: m.createdAt, date: fromDbDate(m.postingDate), kind: m.kind, status: m.status, bottlesChange: s.change, recordedQty: m.qty, bottles: s.bottles, depositNeededChange: s.needAfter - s.needBefore, note: m.note, moveId: m.id, transactionId: m.transactionId });
    }
    for (const l of lines) rows.push({ at: l.transaction.createdAt, date: fromDbDate(l.postingDate), kind: 'deposit-money', ref: l.transaction.ref, type: l.transaction.type, depositPaidChange: l.credit - l.debit, transactionId: l.transactionId });
    rows.sort((a, b) => (a.date + a.at.toISOString()).localeCompare(b.date + b.at.toISOString()));
    const s = await this.summary(customerId);
    return { ...s, rows: rows.reverse() };
  }

  // -------------------------------------------------------------- returns waiting for approval

  async pendingReturns(upTo?: string) {
    return this.prisma.bottleMove.findMany({ where: { status: 'PENDING', postingDate: upTo ? { lte: toDbDate(upTo) } : undefined }, include: { customer: true }, orderBy: { createdAt: 'asc' } });
  }

  /** Deposit → water moves of a customer that are waiting for the owner or (for one return) already posted. */
  private async movesOf(customerId: string, moveId: string, db: Db) {
    const rows = await db.transaction.findMany({ where: { type: 'balMove', customerId, status: { in: ['PENDING', 'POSTED'] } } });
    const own = rows.filter((t: any) => t.data?.bottleMoveId === moveId), others = rows.filter((t: any) => t.status === 'PENDING' && t.data?.bottleMoveId !== moveId && t.data?.dir === 'dep2water');
    const sum = (l: typeof rows) => l.reduce((s, t) => s + (t.amount ?? 0), 0);
    return { held: sum(others), posted: sum(own.filter((t) => t.status === 'POSTED')) };
  }

  /**
   * Preview: balances now and after accepting `qty` bottles with a deposit amount (default = what those bottles carry).
   * `settle` is the part of the refundable deposit that pays the water bill.
   */
  async preview(moveId: string, qty?: number, amount?: number | null, settle = 0, db: Db = this.prisma) {
    const m = await db.bottleMove.findUnique({ where: { id: moveId } });
    if (!m) throw new NotFoundException('Return not found.');
    const max = Math.abs(m.qty);
    const nowW = await this.walk(m.customerId, db, { moveId, approvedQty: 0, depositRelease: null });
    // by default accept what was recorded, but never more bottles than the customer has
    const n = qty == null ? Math.min(max, Math.max(0, nowW.bottles)) : Math.max(0, Math.min(max, Math.floor(qty)));
    const defW = await this.walk(m.customerId, db, { moveId, approvedQty: n, depositRelease: null });
    const carry = nowW.needed - defW.needed;
    const amt = amount == null ? carry : amount;
    const { held, posted } = await this.movesOf(m.customerId, moveId, db); // deciding again replaces this return's earlier settlement
    const paid = (await this.summary(m.customerId, db)).paid + posted;
    const water = (await this.ledger.balance('ar:' + m.customerId, undefined, db)) + posted;
    const afterNeeded = defW.needed + (carry - amt);
    const limit = n > 0 ? settleMax(water, afterNeeded - paid, held) : 0, s = Math.max(0, Math.min(limit, Math.floor(settle) || 0));
    return { moveId, max, maxAcceptable: Math.min(max, Math.max(0, nowW.bottles)), qty: n, carries: carry, amount: amt, water,
      waterAfter: water - s, settle: { max: limit, amount: s, held },
      now: { bottles: nowW.bottles, needed: nowW.needed, paid, due: nowW.needed - paid },
      after: { bottles: defW.bottles, needed: afterNeeded, paid: paid - s, due: afterNeeded - paid + s } };
  }

  /** Owner or admin decides (or, until the day is closed, re-decides) a return. Posts the approved amount as is. */
  async decide(actor: Actor, moveId: string, qty: number, amount: number | null | undefined, reason?: string, also?: WithDecision) {
    const first = await this.prisma.bottleMove.findUnique({ where: { id: moveId }, include: { customer: true } });
    if (!first || first.qty >= 0) throw new NotFoundException('Return not found.');
    const max = Math.abs(first.qty);
    if (!Number.isInteger(qty) || qty < 0 || qty > max) throw new BadRequestException(`Enter 0 to ${max} bottles.`);
    if (amount != null && (!Number.isInteger(amount) || amount < 0)) throw new BadRequestException('Enter the deposit amount in whole rupees (0 or more).');
    await this.prisma.$transaction(async (db) => {
      await lockFor(db, customerLock(first.customerId));
      const m = { ...(await db.bottleMove.findUniqueOrThrow({ where: { id: moveId } })), customer: first.customer };
      if (also) await also.before(db, m.customerId);
      const p = await this.preview(moveId, qty, amount ?? null, 0, db);
      if (p.after.bottles < 0) throw new BadRequestException(`Only ${p.now.bottles} bottles are with the customer. Accept at most ${p.now.bottles}.`);
      const changed = qty < max || (amount != null && amount !== p.carries);
      const why = String(reason || '').trim();
      if (changed && why.length < 5) throw new BadRequestException('Write the reason (a few words) for changing the bottles or the amount.');
      const editing = m.status !== 'PENDING';
      await db.bottleMove.update({ where: { id: moveId }, data: {
        status: qty > 0 ? 'POSTED' : 'REJECTED', approvedQty: qty, depositRelease: qty > 0 && amount != null && amount !== p.carries ? amount : null,
        decidedAt: new Date(), decidedById: actor.id, decidedReason: why || null } });
      await this.audit.log(actor, (editing ? 'Bottle return changed · ' : '') + (qty > 0 ? 'Bottle return approved' : 'Bottle return rejected'),
        `${m.customer.number} · ${m.customer.name} · ${m.customer.phone} · ${qty} of ${max} bottles · deposit PKR ${qty > 0 ? p.amount : 0}`, why || null, { carries: p.carries }, db);
      if (qty > 0 && !editing) await this.notify.notify(m.customerId, 'rental', `${qty} × 19L bottle return accepted · deposit PKR ${p.amount} credited`, db);
      if (also) await also.after(db, m.customerId, qty);
    }, { timeout: 15000 });
    return { status: qty > 0 ? 'POSTED' : 'REJECTED', ...(await this.preview(moveId, qty, amount ?? null)) };
  }
}
