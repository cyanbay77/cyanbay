import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { lockFor } from '../common/lock';
import { codeFor } from '../common/codes';
import { Actor } from '../common/auth.types';
import { fromDbDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';
import { LedgerService } from '../ledger/ledger.service';
import { NotifyService } from '../notify/notify.service';
import { LoyaltyService } from '../loyalty/loyalty.service';

export const CANCEL_DAYS = 5;
const pkDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d);
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/**
 * Store: items set by the owner (cash, points or both). Customers order; points are held at order, nothing is charged until delivery.
 * The customer can cancel within 5 days of ordering while the order is pending. On delivery a cash item is added to the water bill
 * ("Store purchase") and a points item is redeemed.
 */
@Injectable()
export class StoreService {
  constructor(private prisma: PrismaService, private posting: PostingService, private ledger: LedgerService, private loyalty: LoyaltyService, private notify: NotifyService, private audit: AuditService) {}

  items(all = false) { return this.prisma.storeItem.findMany({ where: all ? {} : { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }); }

  async saveItem(actor: Actor, id: string | null, d: { code?: string; name?: string; description?: string; pay?: string; cashPrice?: number; points?: number; active?: boolean; sortOrder?: number }) {
    if (d.pay && !['both', 'cash', 'points'].includes(d.pay)) throw new BadRequestException('Pick how it can be paid.');
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'code:store');
      const { code: typed, ...rest } = d;
      const taken = typed ? await db.storeItem.findUnique({ where: { code: typed } }) : null;
      if (taken && taken.id !== id) throw new BadRequestException(`There is already a store item with the code ${typed}.`);
      const it = id ? await db.storeItem.update({ where: { id }, data: { ...rest, code: typed ?? undefined } }) : await db.storeItem.create({ data: { name: d.name || 'New item', ...rest, code: await codeFor(db, 'store', typed) } });
      await this.audit.log(actor, id ? 'Store item changed' : 'Store item added', `${it.code} · ${it.name}`, null, {}, db);
      return it;
    });
  }

  /** Only an item nobody has ordered can be deleted; the others are switched off so old orders keep it. */
  async removeItem(actor: Actor, id: string) {
    const it = await this.prisma.storeItem.findUnique({ where: { id }, include: { _count: { select: { orders: true } } } });
    if (!it) throw new NotFoundException('Store item not found.');
    if (it._count.orders) throw new BadRequestException(`${it.name} has ${it._count.orders} order${it._count.orders > 1 ? 's' : ''}, so it cannot be deleted. Switch it off instead.`);
    await this.prisma.$transaction(async (db) => { await db.storeItem.delete({ where: { id } }); await this.audit.log(actor, 'Store item deleted', it.name, null, {}, db); });
    return it;
  }

  view(o: any) {
    const ordered = pkDate(o.createdAt), cancelBy = addDays(ordered, CANCEL_DAYS);
    const state = o.status === 'OPEN' ? (todayPk() <= cancelBy ? 'pending' : 'pending-locked') : o.status === 'DELIVERED' ? 'delivered' : 'cancelled';
    return { id: o.id, ref: o.ref, item: o.itemName, pay: o.pay, cash: o.cash, points: o.points, status: o.status, state, orderedOn: ordered, cancelBy, canCancel: state === 'pending', settledAt: o.settledAt, settledBy: o.settledBy, cancelReason: o.cancelReason,
      label: { pending: 'Pending', 'pending-locked': 'Pending · cancel window closed', delivered: 'Delivered', cancelled: 'Cancelled' }[state] };
  }

  async order(actor: Actor, itemId: string, pay: 'cash' | 'points') {
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: actor.id } });
    if (c.status !== 'ACTIVE') throw new BadRequestException('Your account is not active.');
    const it = await this.prisma.storeItem.findUnique({ where: { id: itemId } });
    if (!it || !it.active) throw new BadRequestException('This item is not in the store any more.');
    if (pay === 'points' && it.pay === 'cash') throw new BadRequestException(it.name + ' can only be bought with cash.');
    if (pay === 'cash' && it.pay === 'points') throw new BadRequestException(it.name + ' can only be bought with points.');
    if (pay === 'cash' && (await this.ledger.balance('ar:' + c.id)) >= c.creditLimit) throw new BadRequestException('Your balance has reached your credit limit. Pay first, or use points.');
    if (pay === 'points' && (await this.loyalty.walk(c.id)).available < it.points) throw new BadRequestException('Not enough points.');
    return this.prisma.$transaction(async (db) => {
      const o = await db.storeOrder.create({ data: { customerId: c.id, itemId: it.id, itemName: it.name, pay, cash: pay === 'cash' ? it.cashPrice : 0, points: pay === 'points' ? it.points : 0 } });
      if (pay === 'points') await db.pointsEntry.create({ data: { customerId: c.id, kind: 'hold', pts: -it.points, date: toDbDate(todayPk()), orderId: o.id, note: `Held for ${o.ref} · ${it.name}` } });
      await this.notify.notify(c.id, 'store', `Store order ${o.ref}: ${it.name} · ${pay === 'points' ? it.points + ' points' : 'PKR ' + it.cashPrice} · you can cancel until ${addDays(todayPk(), CANCEL_DAYS)}`, db);
      return this.view(o);
    });
  }

  async mine(actor: Actor) {
    return (await this.prisma.storeOrder.findMany({ where: { customerId: actor.id }, orderBy: { createdAt: 'desc' } })).map((o) => this.view(o));
  }

  async list(status?: string) {
    const rows = await this.prisma.storeOrder.findMany({ where: status ? { status } : {}, include: { customer: { include: { area: { include: { rider: true } } } } }, orderBy: { createdAt: 'desc' }, take: 500 });
    return rows.map((o) => ({ ...this.view(o), customer: { id: o.customer.id, number: o.customer.number, name: o.customer.name, phone: o.customer.phone, area: o.customer.area?.name ?? null, rider: o.customer.area?.rider?.name ?? null } }));
  }

  async cancel(actor: Actor, id: string, reason?: string) {
    const o = await this.prisma.storeOrder.findUnique({ where: { id } });
    if (!o || (actor.kind === 'customer' && o.customerId !== actor.id)) throw new NotFoundException('Order not found.');
    if (o.status !== 'OPEN') throw new BadRequestException('This order is already ' + o.status.toLowerCase() + '.');
    const v = this.view(o);
    if (actor.kind === 'customer' && !v.canCancel) throw new ForbiddenException(`The cancel window closed on ${v.cancelBy}.`);
    const why = String(reason || '').trim();
    if (actor.kind === 'staff' && why.length < 5) throw new BadRequestException('Write the reason (a few words). The customer sees it.');
    return this.prisma.$transaction(async (db) => {
      const u = await db.storeOrder.update({ where: { id }, data: { status: 'CANCELLED', settledAt: new Date(), settledBy: actor.kind === 'customer' ? 'customer' : actor.name, cancelReason: why || null } });
      if (o.pay === 'points') await db.pointsEntry.create({ data: { customerId: o.customerId, kind: 'release', pts: o.points, date: toDbDate(todayPk()), orderId: o.id, note: `Released: ${o.ref} cancelled` } });
      await this.notify.notify(o.customerId, 'store', `Store order ${o.ref} cancelled${actor.kind === 'customer' ? ' by you' : ' by Cyan Bay' + (why ? ': ' + why : '')}.${o.pay === 'points' ? ` ${o.points} points are back.` : ''}`, db);
      if (actor.kind === 'staff') await this.audit.log(actor, 'Store order cancelled', `${o.ref} · ${o.itemName}`, why, {}, db);
      return this.view(u);
    });
  }

  async deliver(actor: Actor, id: string) {
    const o = await this.prisma.storeOrder.findUnique({ where: { id }, include: { customer: true } });
    if (!o) throw new NotFoundException('Order not found.');
    if (o.status !== 'OPEN') throw new BadRequestException('This order is already ' + o.status.toLowerCase() + '.');
    return this.prisma.$transaction(async (db) => {
      let txId: string | null = null;
      if (o.pay === 'cash' && o.cash > 0) {
        const { tx } = await this.posting.postWith(db, actor, { type: 'storeSale', postingDate: todayPk(), customerId: o.customerId, amount: o.cash, note: `Store purchase · ${o.ref} · ${o.itemName} × 1`, data: { order: o.ref },
          lines: [{ account: 'ar:' + o.customerId, debit: o.cash }, { account: 'rev:store', credit: o.cash }] });
        txId = tx.id;
      }
      if (o.pay === 'points') await db.pointsEntry.updateMany({ where: { orderId: o.id, kind: 'hold' }, data: { kind: 'redeem', note: `Redeemed · Store · ${o.ref} · ${o.itemName} × 1` } });
      const u = await db.storeOrder.update({ where: { id }, data: { status: 'DELIVERED', settledAt: new Date(), settledBy: actor.name, txId } });
      await this.notify.notify(o.customerId, 'store', `Store order ${o.ref} delivered: ${o.itemName}${o.pay === 'cash' ? ` · PKR ${o.cash} added to your water bill` : ` · ${o.points} points used`}`, db);
      await this.audit.log(actor, 'Store order delivered', `${o.ref} · ${o.customer.number} · ${o.customer.name}`, null, {}, db);
      return this.view(u);
    });
  }
}
