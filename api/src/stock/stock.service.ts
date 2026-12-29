import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor, canViewAll } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { lockFor, money } from '../common/lock';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';

/** Stock held by the admin and the riders together. Every other holder is a branch code (the Master branch is the owner's). */
export const ADM = 'ADM';
export interface StockItem { productId: string; qty: number }
export interface Place { holder: string; name: string; person: string | null; master: boolean }

/**
 * Bottles and caps for sale. A holder's quantity is the sum of his stock moves; moves are only written with a transaction,
 * so they are dated, locked and corrected with it. Stock sent to someone stays with the sender until it is accepted, but cannot be sold.
 */
@Injectable()
export class StockService {
  constructor(private prisma: PrismaService, private posting: PostingService, private audit: AuditService) {}

  products(db: Db = this.prisma) {
    return db.product.findMany({ where: { kind: 'GOODS', trackStock: true, active: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  }

  async places(db: Db = this.prisma): Promise<Place[]> {
    const branches = await db.branch.findMany({ where: { active: true }, orderBy: [{ isMaster: 'desc' }, { name: 'asc' }] });
    const staff = await db.user.findMany({ where: { active: true, role: { in: ['OWNER', 'ADMIN', 'BRANCH_REP'] } }, orderBy: { createdAt: 'asc' } });
    const owner = staff.find((u) => u.role === 'OWNER'), admin = staff.find((u) => u.role === 'ADMIN');
    return [
      ...branches.map((b) => ({ holder: b.id, name: b.name, person: (b.isMaster ? owner : staff.find((u) => u.role === 'BRANCH_REP' && u.branchId === b.id))?.name ?? null, master: b.isMaster })),
      { holder: ADM, name: 'Admin and riders', person: admin?.name ?? null, master: false },
    ];
  }

  /** The holder a person looks after: the owner the Master branch, the admin his and the riders' stock, a rep his branch. */
  async holderOf(actor: Actor, db: Db = this.prisma): Promise<string | null> {
    if (actor.role === 'OWNER') return (await db.branch.findFirst({ where: { isMaster: true } }))?.id ?? null;
    if (actor.role === 'ADMIN') return ADM;
    return actor.role === 'BRANCH_REP' ? actor.branchId ?? null : null;
  }

  async onHand(holder: string, db: Db = this.prisma, upTo?: string): Promise<Record<string, number>> {
    const rows = await db.stockMove.groupBy({ by: ['productId'], where: { holder, postingDate: upTo ? { lte: toDbDate(upTo) } : undefined }, _sum: { qty: true } });
    return Object.fromEntries(rows.map((r) => [r.productId, r._sum.qty ?? 0]));
  }

  async inTransit(holder: string, db: Db = this.prisma): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const h of await db.handover.findMany({ where: { kind: 'STOCK', status: 'OPEN', fromHolder: holder } })) for (const i of (h.items ?? []) as unknown as StockItem[]) out[i.productId] = (out[i.productId] ?? 0) + i.qty;
    return out;
  }

  /** What can still be sold or sent. */
  async free(holder: string, db: Db = this.prisma): Promise<Record<string, number>> {
    const [have, sent] = [await this.onHand(holder, db), await this.inTransit(holder, db)];
    return Object.fromEntries(Object.keys(have).map((k) => [k, have[k] - (sent[k] ?? 0)]));
  }

  /** Quantities as whole numbers, one line per stocked product. */
  async checkItems(items: StockItem[], db: Db = this.prisma): Promise<(StockItem & { name: string })[]> {
    const products = await this.products(db), sum = new Map<string, number>();
    for (const i of items ?? []) {
      if (!Number.isInteger(i.qty) || i.qty < 0) throw new BadRequestException('Use whole numbers.');
      if (!products.find((p) => p.id === i.productId)) throw new BadRequestException('Stock is not kept for ' + i.productId + '.');
      if (i.qty) sum.set(i.productId, (sum.get(i.productId) ?? 0) + i.qty);
    }
    if (!sum.size) throw new BadRequestException('Enter the quantity of at least one item.');
    return [...sum].map(([productId, qty]) => ({ productId, qty, name: products.find((p) => p.id === productId)!.name }));
  }

  async requireFree(holder: string, items: (StockItem & { name: string })[], db: Db) {
    const free = await this.free(holder, db);
    const short = items.find((i) => i.qty > (free[i.productId] ?? 0));
    if (short) throw new BadRequestException(`Only ${Math.max(0, free[short.productId] ?? 0)} × ${short.name} in stock.`);
  }

  move(db: Db, transactionId: string, date: string, holder: string, items: StockItem[], sign: 1 | -1) {
    return db.stockMove.createMany({ data: items.map((i) => ({ transactionId, holder, productId: i.productId, qty: sign * i.qty, postingDate: toDbDate(date) })) });
  }

  text(items: (StockItem & { name: string })[]) { return items.map((i) => `${i.qty} × ${i.name}`).join(', '); }

  private canSee(actor: Actor, p: Place) { return canViewAll(actor) || p.holder === actor.branchId; }

  /** `upTo`: what was held at the end of a past day (what was in transit then is not known). */
  async summary(actor: Actor, upTo?: string) {
    const products = await this.products(), own = await this.holderOf(actor);
    const rows = [];
    for (const p of (await this.places()).filter((x) => this.canSee(actor, x))) {
      const [have, sent] = [await this.onHand(p.holder, this.prisma, upTo), upTo ? {} as Record<string, number> : await this.inTransit(p.holder)];
      rows.push({ ...p, mine: p.holder === own, items: products.map((x) => ({ productId: x.id, name: x.name, qty: have[x.id] ?? 0, inTransit: sent[x.id] ?? 0, free: (have[x.id] ?? 0) - (sent[x.id] ?? 0) })) });
    }
    return { products: products.map((p) => ({ id: p.id, name: p.name })), places: rows };
  }

  /** Movements of one holder between two dates, oldest first, with the running quantity of each product. */
  async ledger(actor: Actor, holder: string, from?: string, to?: string) {
    const place = (await this.places()).find((p) => p.holder === holder);
    if (!place || !this.canSee(actor, place)) throw new ForbiddenException('You cannot see this stock.');
    const t = to && isIsoDate(to) ? to : todayPk(), f = from && isIsoDate(from) ? from : t.slice(0, 8) + '01';
    const products = await this.products();
    const moves = await this.prisma.stockMove.findMany({ where: { holder, postingDate: { lte: toDbDate(t) } }, include: { transaction: true }, orderBy: [{ postingDate: 'asc' }, { transaction: { createdAt: 'asc' } }] });
    const bal: Record<string, number> = Object.fromEntries(products.map((p) => [p.id, 0]));
    for (const m of moves.filter((x) => fromDbDate(x.postingDate)! < f)) bal[m.productId] = (bal[m.productId] ?? 0) + m.qty;
    const opening = { ...bal };
    const customers = await this.prisma.customer.findMany({ where: { id: { in: moves.map((m) => m.transaction.customerId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const names = new Map((await this.places()).map((p) => [p.holder, p.name]));
    const closes = await this.prisma.dayClose.findMany({ where: { role: { in: [...new Set(moves.map((m) => m.transaction.lockRole))] }, date: { gte: toDbDate(f), lte: toDbDate(t) }, reopenedAt: null }, select: { role: true, date: true } });
    const locked = new Set(closes.map((c) => c.role + '|' + fromDbDate(c.date)));
    const rows = new Map<string, any>();
    for (const m of moves.filter((x) => fromDbDate(x.postingDate)! >= f)) {
      const x = m.transaction, d = x.data as any;
      bal[m.productId] = (bal[m.productId] ?? 0) + m.qty;
      const other = x.customerId ? customers.find((c) => c.id === x.customerId)?.name ?? '' : x.type === 'stockHandover' ? names.get(d.from === holder ? d.to : d.from) ?? '' : x.type === 'bottleSale' ? 'Walk-in customer' : '';
      const row = rows.get(x.id) ?? { ref: x.ref, type: x.type, note: x.note, other, date: fromDbDate(m.postingDate), createdAt: x.createdAt, by: x.createdBy, locked: locked.has(x.lockRole + '|' + fromDbDate(m.postingDate)), change: {} };
      row.change[m.productId] = (row.change[m.productId] ?? 0) + m.qty;
      row.balance = { ...bal };
      rows.set(x.id, row);
    }
    return { holder, name: place.name, from: f, to: t, products: products.map((p) => ({ id: p.id, name: p.name })), opening, closing: bal, rows: [...rows.values()] };
  }

  /** Owner: stock bought into the Master branch (or already owned: cost 0). The cost is an expense on the day it is bought. */
  async purchase(actor: Actor, d: { items: (StockItem & { cost: number })[]; paidFrom?: 'cash' | 'jazz' | 'bank'; note?: string }) {
    const holder = await this.holderOf(actor);
    if (!holder) throw new BadRequestException('Set up the Master branch first.');
    const items = await this.checkItems(d.items);
    if (d.items.some((i) => !Number.isInteger(i.cost) || i.cost < 0)) throw new BadRequestException('Enter the cost of each piece in whole rupees (0 if you already own it).');
    const total = d.items.reduce((s, i) => s + i.qty * i.cost, 0), from = d.paidFrom === 'jazz' || d.paidFrom === 'bank' ? d.paidFrom : 'cash:' + actor.id;
    const date = todayPk(), note = `${this.text(items)} bought${d.note?.trim() ? ' · ' + d.note.trim() : ''}`;
    return this.prisma.$transaction(async (db) => {
      const { tx } = await this.posting.postWith(db, actor, { type: 'stockPurchase', postingDate: date, branchId: holder, amount: total, method: total ? (from.startsWith('cash') ? 'cash' : from) : null, note, data: { items: d.items },
        lines: total ? [{ account: 'exp:stock', debit: total }, { account: from, credit: total }] : [], allowNoLines: true });
      await this.move(db, tx.id, date, holder, items, 1);
      await this.audit.log(actor, 'Stock added', `${tx.ref} · ${note} · ${money(total)}`, null, {}, db);
      return { ref: tx.ref, total };
    });
  }

  /** Owner corrects a count (e.g. breakage or a difference found at a day close), with a reason. */
  async adjust(actor: Actor, d: { holder: string; productId: string; qty: number; reason: string }) {
    const place = (await this.places()).find((p) => p.holder === d.holder);
    if (!place) throw new BadRequestException('Pick whose stock to correct.');
    if (!Number.isInteger(d.qty) || !d.qty) throw new BadRequestException('Enter how many to add or remove.');
    const why = String(d.reason || '').trim();
    if (why.length < 5) throw new BadRequestException('Write the reason (a few words).');
    const [item] = await this.checkItems([{ productId: d.productId, qty: Math.abs(d.qty) }]);
    const date = todayPk();
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'stock:' + d.holder);
      if (d.qty < 0) await this.requireFree(d.holder, [item], db);
      const note = `${d.qty > 0 ? '+' : '−'}${item.qty} × ${item.name} · ${why}`;
      const { tx } = await this.posting.postWith(db, actor, { type: 'stockAdjust', postingDate: date, branchId: d.holder === ADM ? null : d.holder, note, data: { holder: d.holder }, lines: [], allowNoLines: true });
      await this.move(db, tx.id, date, d.holder, [item], d.qty > 0 ? 1 : -1);
      await this.audit.log(actor, 'Stock corrected', `${tx.ref} · ${place.name} · ${note}`, why, {}, db);
      return { ref: tx.ref };
    });
  }
}
