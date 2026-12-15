import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PostingService, LineInput } from '../ledger/posting.service';
import { PricingService } from '../setup/pricing.service';
import { BottlesService } from '../bottles/bottles.service';
import { NotifyService } from '../notify/notify.service';
import { LoyaltyService } from '../loyalty/loyalty.service';

const pk = (n: number) => 'PKR ' + new Intl.NumberFormat('en-US').format(n);


export interface VisitItem { productId: string; qty: number }
export interface RecordVisitInput {
  clientId?: string;           // unique id from the phone: a resend is ignored
  customerId?: string;         // scanned QR; omit for a no-QR sale
  noqr?: { name?: string; phone?: string };
  items?: VisitItem[];         // filled bottles / products given
  empties19?: number;          // 19L empties taken back
  cash?: number;               // cash received
  offDayBookingId?: string;    // delivering an off-day booking (adds the off-day charge per 19L)
  pin?: { lat: number; lng: number };
}

/**
 * The rider's entry at a customer's door: delivery, payment, empties, or any mix.
 *
 * Money (one database transaction):
 *   bill:    customer water account (debit) / revenue per product (credit), at the customer's own prices for today
 *   cash:    rider's cash (debit) / split by the default rule:
 *            1. water bill (today's and older), 2. deposit due (including bottles left today), 3. the rest is a water advance
 * Bottles:  filled 19L given minus empties back. More empties than filled waits for owner/admin approval
 *           and changes nothing for the customer until then.
 */
@Injectable()
export class DeliveriesService {
  constructor(private prisma: PrismaService, private posting: PostingService, private pricing: PricingService, private bottles: BottlesService, private audit: AuditService, private notify: NotifyService, private loyalty: LoyaltyService) {}

  private int(n: unknown, what: string) {
    const v = n == null ? 0 : Number(n);
    if (!Number.isInteger(v) || v < 0) throw new BadRequestException(`${what} must be a whole number, 0 or more.`);
    return v;
  }

  /** Splits cash: water bill first, then deposit due, then advance. */
  static split(cash: number, waterDue: number, depositDue: number) {
    const water = Math.min(cash, Math.max(0, waterDue));
    const deposit = Math.min(cash - water, Math.max(0, depositDue));
    return { water, deposit, advance: cash - water - deposit };
  }

  async record(actor: Actor, input: RecordVisitInput) {
    if (actor.kind !== 'staff' || !['RIDER', 'ADMIN', 'OWNER'].includes(actor.role!)) throw new ForbiddenException('Only riders record deliveries.');
    const items = (input.items || []).filter((i) => this.int(i.qty, 'Quantity') > 0);
    const empties = this.int(input.empties19, 'Empties');
    const cash = this.int(input.cash, 'Cash');
    const date = todayPk(); // rider entries are always dated today

    if (input.clientId) {
      const dup = await this.prisma.transaction.findUnique({ where: { clientId: input.clientId } });
      if (dup) return { duplicate: true, ref: dup.ref, id: dup.id };
    }
    if (!input.customerId) return this.recordNoQr(actor, { ...input, items, empties19: empties, cash }, date);

    const c = await this.prisma.customer.findUnique({ where: { id: input.customerId }, include: { area: true } });
    if (!c) throw new NotFoundException('Customer not found.');
    if (c.status === 'PENDING' || c.status === 'REJECTED') throw new BadRequestException('This customer is not approved.');
    if (c.status === 'DEACTIVATED' && items.length) throw new BadRequestException('Deactivated customer: only payments and bottle returns are allowed.');
    if (!items.length && !empties && !cash) throw new BadRequestException('Enter the bottles given, the empties back or the cash received.');

    return this.prisma.$transaction(async (db) => {
      const prices = await this.pricing.customerPrices(c.id, date, db);
      let booking = null as null | { id: string; ref: string };
      if (input.offDayBookingId) {
        const b = await db.offDayBooking.findUnique({ where: { id: input.offDayBookingId } });
        if (!b || b.customerId !== c.id || fromDbDate(b.forDate) !== date || b.status !== 'BOOKED') throw new BadRequestException('This off-day booking is not for today.');
        booking = b;
      }
      const lines: LineInput[] = [];
      const billed = items.map((i) => {
        const product = i.productId;
        if (prices[product] == null) throw new BadRequestException('No price set for ' + product + '.');
        return { productId: product, qty: i.qty, rate: prices[product] };
      });
      const filled19 = billed.filter((b) => b.productId === 'R19').reduce((s, b) => s + b.qty, 0);
      if (booking && filled19 > 0) billed.push({ productId: 'OFF', qty: filled19, rate: prices.OFF ?? 0 });
      const products = await db.product.findMany({ where: { id: { in: billed.map((b) => b.productId) } } });
      const revenue: Record<string, number> = {};
      let bill = 0;
      for (const b of billed) {
        const amt = b.qty * b.rate; bill += amt;
        if (!amt) continue;
        const acc = products.find((p) => p.id === b.productId)?.revenueAccountCode || 'rev:bottles';
        revenue[acc] = (revenue[acc] || 0) + amt;
      }
      if (bill > 0) { lines.push({ account: 'ar:' + c.id, debit: bill }); for (const [acc, amt] of Object.entries(revenue)) lines.push({ account: acc, credit: amt }); }

      // bottles: the deposit due includes the bottles left today
      const net = filled19 - Math.min(empties, filled19), extra = Math.max(0, empties - filled19);
      const waterBefore = await this.balance(db, 'ar:' + c.id);
      const depBefore = await this.bottles.summary(c.id, db);
      const rateToday = prices.DEP ?? 0;
      const split = DeliveriesService.split(cash, waterBefore + bill, depBefore.due + net * rateToday);
      if (cash > 0) {
        lines.push({ account: 'cash:' + actor.id, debit: cash });
        if (split.water + split.advance > 0) lines.push({ account: 'ar:' + c.id, credit: split.water + split.advance });
        if (split.deposit > 0) lines.push({ account: 'dep:' + c.id, credit: split.deposit });
      }

      const type = items.length ? 'sale' : cash && !empties ? 'payment' : 'empties';
      const note = [items.length ? billed.map((b) => `${b.qty} × ${b.productId}`).join(', ') : '', empties ? `${empties} × 19L empties back` : '', cash ? `cash PKR ${cash}` : ''].filter(Boolean).join(' · ');
      const data = { items: billed, empties19: empties, split, bill, offDayBookingId: booking?.id ?? null, pin: input.pin ?? null, netBottles: net, extraEmpties: extra };
      const { tx } = await this.posting.postWith(db, actor, { type, postingDate: date, customerId: c.id, amount: cash || bill || null, method: cash ? 'cash' : null, note, data, clientId: input.clientId, lines, allowNoLines: true });

      if (net !== 0) await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'delivery', qty: net, createdById: actor.id } });
      if (extra > 0) await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'empties', qty: -extra, status: 'PENDING', createdById: actor.id, note: `${extra} more empties back than filled given` } });
      if (booking && filled19 > 0) await db.offDayBooking.update({ where: { id: booking.id }, data: { status: 'DELIVERED', deliveryTxId: tx.id } });
      if (input.pin) await db.customer.update({ where: { id: c.id }, data: { pinLat: input.pin.lat, pinLng: input.pin.lng, pinSource: 'rider' } });
      // customer alerts: the delivery and the cash are two separate lines
      if (items.length) await this.notify.notify(c.id, booking ? 'offday' : 'delivery', `${booking ? 'Off-day delivery delivered: ' : 'Delivered: '}${billed.filter((b) => b.productId !== 'OFF').map((b) => `${b.qty} × ${b.productId === 'R19' ? '19L' : b.productId === 'R13' ? '13L' : b.productId}`).join(', ')} · ${pk(bill)}`, db);
      if (cash) await this.notify.notify(c.id, 'payment', `Paid ${pk(cash)} cash to the rider`, db);
      if (filled19) await this.loyalty.earn(db, c.id, filled19, date, tx.id);

      const waterAfter = waterBefore + bill - (split.water + split.advance);
      return { duplicate: false, ref: tx.ref, id: tx.id, bill, split, bottlesLeft: net, emptiesWaitingApproval: extra, waterBalance: waterAfter, overCreditLimit: waterAfter > c.creditLimit };
    });
  }

  private async balance(db: Db, code: string) {
    const acc = await db.account.findUnique({ where: { code } });
    if (!acc) return 0;
    const agg = await db.transactionLine.aggregate({ where: { accountId: acc.id }, _sum: { debit: true, credit: true } });
    return (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
  }

  /** No QR: cash goes to "no-QR collections" until the admin allocates the sale to a customer. Name and mobile are optional. */
  private async recordNoQr(actor: Actor, input: RecordVisitInput & { items: VisitItem[]; empties19: number; cash: number }, date: string) {
    if (!input.items.length && !input.cash) throw new BadRequestException('Enter the bottles delivered or the cash received.');
    const data = { items: input.items, empties19: input.empties19, noqr: { name: input.noqr?.name?.trim() || null, phone: input.noqr?.phone?.trim() || null }, pin: input.pin ?? null, allocatedTo: null };
    const note = 'No QR · ' + [input.items.map((i) => `${i.qty} × ${i.productId}`).join(', '), input.cash ? `cash PKR ${input.cash}` : ''].filter(Boolean).join(' · ');
    const { tx } = input.cash > 0
      ? await this.posting.post(actor, { type: 'noqrSale', postingDate: date, amount: input.cash, method: 'cash', note, data, clientId: input.clientId, lines: [{ account: 'cash:' + actor.id, debit: input.cash }, { account: 'noqr', credit: input.cash }] })
      : await this.posting.post(actor, { type: 'noqrSale', postingDate: date, note, data, clientId: input.clientId, lines: [], allowNoLines: true });
    return { duplicate: false, ref: tx.ref, id: tx.id, noqr: true, message: 'Saved. The admin will allocate it to the customer.' };
  }

  async unallocated(upTo?: string) {
    const rows = await this.prisma.transaction.findMany({ where: { type: 'noqrSale', postingDate: upTo ? { lte: toDbDate(upTo) } : undefined }, orderBy: { createdAt: 'asc' } });
    return rows.filter((t: any) => !t.data?.allocatedTo).map((t: any) => ({ id: t.id, ref: t.ref, date: fromDbDate(t.postingDate), createdAt: t.createdAt, by: t.createdBy, cash: t.amount ?? 0, items: t.data.items, empties19: t.data.empties19, given: t.data.noqr, pin: t.data.pin }));
  }

  /**
   * Admin allocates a no-QR sale to a customer: the bottles are billed at that customer's prices, and the cash moves from
   * "no-QR collections" to the customer with the default split. Posted on the original date.
   */
  async allocateNoQr(actor: Actor, txId: string, customerId: string) {
    const t: any = await this.prisma.transaction.findUnique({ where: { id: txId } });
    if (!t || t.type !== 'noqrSale') throw new NotFoundException('No-QR sale not found.');
    if (t.data?.allocatedTo) throw new BadRequestException('Already allocated.');
    const c = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!c || c.status === 'PENDING' || c.status === 'REJECTED') throw new BadRequestException('Pick an approved customer.');
    const date = fromDbDate(t.postingDate)!;
    const cash = t.amount ?? 0;
    return this.prisma.$transaction(async (db) => {
      const prices = await this.pricing.customerPrices(c.id, date, db);
      const items: VisitItem[] = t.data.items || [];
      const products = await db.product.findMany({ where: { id: { in: items.map((i) => i.productId) } } });
      const lines: LineInput[] = [];
      let bill = 0; const revenue: Record<string, number> = {};
      for (const i of items) {
        const amt = i.qty * (prices[i.productId] ?? 0); bill += amt;
        if (amt) { const acc = products.find((p) => p.id === i.productId)?.revenueAccountCode || 'rev:bottles'; revenue[acc] = (revenue[acc] || 0) + amt; }
      }
      if (bill > 0) { lines.push({ account: 'ar:' + c.id, debit: bill }); for (const [a, v] of Object.entries(revenue)) lines.push({ account: a, credit: v }); }
      const filled19 = items.filter((i) => i.productId === 'R19').reduce((s, i) => s + i.qty, 0);
      const empties = t.data.empties19 || 0;
      const net = filled19 - Math.min(empties, filled19), extra = Math.max(0, empties - filled19);
      const split = DeliveriesService.split(cash, (await this.balance(db, 'ar:' + c.id)) + bill, (await this.bottles.summary(c.id, db)).due + net * (prices.DEP ?? 0));
      if (cash > 0) {
        lines.push({ account: 'noqr', debit: cash });
        if (split.water + split.advance) lines.push({ account: 'ar:' + c.id, credit: split.water + split.advance });
        if (split.deposit) lines.push({ account: 'dep:' + c.id, credit: split.deposit });
      }
      const { tx } = await this.posting.postWith(db, actor, { type: 'noqrAllocation', postingDate: date, lockRole: t.lockRole, customerId: c.id, amount: cash || bill || null, note: `${t.ref} allocated to ${c.number} · ${c.name}`, data: { from: t.id, items, split, bill }, lines, allowNoLines: true });
      if (net) await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'delivery', qty: net, createdById: actor.id } });
      if (extra) await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'empties', qty: -extra, status: 'PENDING', createdById: actor.id } });
      await db.transaction.update({ where: { id: t.id }, data: { data: { ...t.data, allocatedTo: c.id, allocatedBy: actor.name, allocationRef: tx.ref } } });
      await this.audit.log(actor, 'No-QR sale allocated', `${t.ref} → ${c.number} · ${c.name} · ${c.phone}`, null, {}, db);
      return { ref: tx.ref, bill, split };
    });
  }

  // -------------------------------------------------------------- not delivered

  async recordVisit(actor: Actor, d: { customerId: string; code: string; reason?: string; offDayBookingId?: string }) {
    const REASONS: Record<string, string> = { 'not-home': 'Customer not at home', 'not-needed': 'Customer did not need water today', 'credit-limit': 'Balance over the credit limit' };
    const reason = d.code === 'other' ? String(d.reason || '').trim() : REASONS[d.code];
    if (!reason || reason.length < 3) throw new BadRequestException('Pick a reason (or write one).');
    const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
    if (!c) throw new NotFoundException('Customer not found.');
    const v = await this.prisma.visit.create({ data: { customerId: c.id, byId: actor.id, date: toDbDate(todayPk()), code: d.code, reason, offDayBookingId: d.offDayBookingId ?? null } });
    return { id: v.id, reason };
  }

  // -------------------------------------------------------------- route

  /** Today's stops for a rider: customers whose area delivers today, plus off-day bookings for today. */
  async route(actor: Actor, date = todayPk(), riderId?: string) {
    const rid = actor.role === 'RIDER' ? actor.id : riderId;
    const day = new Date(date + 'T00:00:00Z').getUTCDay();
    const areas = await this.prisma.serviceArea.findMany({ where: { active: true, ...(rid ? { riderId: rid } : {}) } });
    const planned = await this.prisma.customer.findMany({ where: { status: 'ACTIVE', areaId: { in: areas.filter((a) => a.deliveryDays.includes(day)).map((a) => a.id) } }, include: { area: true } });
    const bookings = await this.prisma.offDayBooking.findMany({ where: { forDate: toDbDate(date), status: { in: ['BOOKED', 'DELIVERED'] }, customer: { areaId: { in: areas.map((a) => a.id) } } }, include: { customer: { include: { area: true } } } });
    const ids = [...new Set([...planned.map((c) => c.id), ...bookings.map((b) => b.customerId)])];
    const txs = await this.prisma.transaction.findMany({ where: { postingDate: toDbDate(date), customerId: { in: ids }, type: { in: ['sale', 'payment', 'empties'] } }, orderBy: { createdAt: 'asc' } });
    const visits = await this.prisma.visit.findMany({ where: { date: toDbDate(date), customerId: { in: ids } } });
    const stop = async (c: any, booking: any) => {
      const done = txs.filter((t) => t.customerId === c.id);
      const delivered = done.find((t) => t.type === 'sale');
      const v = visits.filter((x) => x.customerId === c.id).pop();
      const dep = await this.bottles.summary(c.id);
      return {
        customer: { id: c.id, number: c.number, name: c.name, phone: c.phone, address: c.address, area: c.area?.name, pin: c.pinLat != null ? { lat: Number(c.pinLat), lng: Number(c.pinLng) } : null, creditLimit: c.creditLimit },
        kind: booking ? 'offday' : 'planned', offDay: booking ? { id: booking.id, ref: booking.ref, qty: booking.qty, amount: booking.amount } : null,
        status: delivered ? 'delivered' : v ? 'not-delivered' : 'pending', deliveredAt: delivered?.createdAt ?? null, notDeliveredReason: v?.reason ?? null,
        waterBalance: await this.balance(this.prisma, 'ar:' + c.id), bottles: dep.bottles, depositDue: dep.due,
      };
    };
    const out = [];
    for (const c of planned) out.push(await stop(c, bookings.find((b) => b.customerId === c.id) || null));
    for (const b of bookings) if (!planned.find((c) => c.id === b.customerId)) out.push(await stop(b.customer, b));
    // pending first, then delivered in delivery-time order
    out.sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || String(a.deliveredAt || '').localeCompare(String(b.deliveredAt || '')) || a.customer.number.localeCompare(b.customer.number));
    return { date, stops: out };
  }

  /** A customer by QR (customer number) for the rider or branch rep. */
  async byNumber(number: string) {
    const c = await this.prisma.customer.findUnique({ where: { number: number.toUpperCase() }, include: { area: true } });
    if (!c || c.status === 'PENDING' || c.status === 'REJECTED') throw new NotFoundException('Customer not found.');
    const dep = await this.bottles.summary(c.id);
    const prices = await this.pricing.customerPrices(c.id);
    return { id: c.id, number: c.number, name: c.name, phone: c.phone, address: c.address, status: c.status, area: c.area?.name, creditLimit: c.creditLimit, prices, waterBalance: await this.balance(this.prisma, 'ar:' + c.id), bottles: dep.bottles, depositDue: dep.due };
  }

  async summary(actor: Actor, date = todayPk()) {
    const txs = await this.prisma.transaction.findMany({ where: { postingDate: toDbDate(date), createdById: actor.id, type: { in: ['sale', 'payment', 'empties', 'noqrSale'] } } });
    const cashBal = await this.balance(this.prisma, 'cash:' + actor.id);
    const inTransit = await this.prisma.handover.aggregate({ where: { fromUserId: actor.id, status: 'OPEN' }, _sum: { amount: true } });
    const sum = (f: (t: any) => number) => txs.reduce((s, t) => s + f(t), 0);
    return {
      date, deliveries: txs.filter((t) => t.type === 'sale').length,
      bottles19Given: sum((t) => (t.data?.items || []).filter((i: any) => i.productId === 'R19').reduce((s: number, i: any) => s + i.qty, 0)),
      empties19Back: sum((t) => t.data?.empties19 || 0), cashToday: sum((t) => (t.method === 'cash' ? t.amount || 0 : 0)),
      cashWithMe: cashBal, handoverInTransit: inTransit._sum.amount ?? 0, cashFree: cashBal - (inTransit._sum.amount ?? 0),
    };
  }
}
