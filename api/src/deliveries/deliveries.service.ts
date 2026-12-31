import { noteCodes } from '../setup/products';
import { mayActOn } from '../common/access';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, todayPk, toDbDate } from '../common/dates';
import { lockFor } from '../common/lock';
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

  /** The most cash one customer may pay at once, at the branch or to a rider: what he owes plus the extra the owner allows him. */
  static checkMost(c: { overpayLimit: number }, cash: number, due: number, deposit = 0) {
    const most = Math.max(0, due) + Math.max(0, deposit) + c.overpayLimit;
    if (cash > most) throw new BadRequestException(`At most ${pk(most)} can be taken: ${deposit > 0 ? 'the water bill and bottle deposit' : 'the bill'} plus ${pk(c.overpayLimit)} allowed over and above it. Anything above the bill is kept as the customer's advance.`);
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
    await mayActOn(this.prisma, actor, c.id);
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
      const p = await this.plan(db, c.id, { items, empties, cash, prices, offDay: !!booking, cashAccount: 'cash:' + actor.id });
      const { billed, filled19, bill, net, extra, split, lines, waterBefore, depositDue } = p;
      if (cash) DeliveriesService.checkMost(c, cash, waterBefore + bill, depositDue); // this delivery and the bottles left with it count as owed

      const type = items.length ? 'sale' : cash && !empties ? 'payment' : 'empties';
      const note = this.note(billed, empties, cash);
      const data = { items: billed, empties19: empties, split, bill, offDayBookingId: booking?.id ?? null, pin: input.pin ?? null, netBottles: net, extraEmpties: extra };
      const { tx } = await this.posting.postWith(db, actor, { type, postingDate: date, customerId: c.id, amount: cash || bill || null, method: cash ? 'cash' : null, note, data, clientId: input.clientId, lines, allowNoLines: true });

      await this.moveBottles(db, c.id, tx.id, date, net, extra, actor.id);
      if (booking && filled19 > 0) await db.offDayBooking.update({ where: { id: booking.id }, data: { status: 'DELIVERED', deliveryTxId: tx.id } });
      if (input.pin) await db.customer.update({ where: { id: c.id }, data: { pinLat: input.pin.lat, pinLng: input.pin.lng, pinSource: 'rider' } });
      // customer alerts: the delivery and the cash are two separate lines
      const shown = items.length ? await noteCodes(db) : null;
      if (shown) await this.notify.notify(c.id, booking ? 'offday' : 'delivery', `${booking ? 'Off-day delivery delivered: ' : 'Delivered: '}${billed.filter((b) => b.productId !== 'OFF').map((b) => shown(`${b.qty} × ${b.productId}`, 'sale')).join(', ')} · ${pk(bill)}`, db);
      if (cash) await this.notify.notify(c.id, 'payment', `Paid ${pk(cash)} cash to the rider`, db);
      if (billed.length) await this.loyalty.earn(db, c.id, billed, date, tx.id);

      const waterAfter = waterBefore + bill - (split.water + split.advance);
      return { duplicate: false, ref: tx.ref, id: tx.id, bill, split, bottlesLeft: net, emptiesWaitingApproval: extra, waterBalance: waterAfter, overCreditLimit: waterAfter > c.creditLimit };
    });
  }

  /**
   * Works out an entry: the bill at these prices, its lines, the bottles left with the customer and how the cash is split.
   * `moves` is false when the entry's bottles are already in the customer's record and stay as they are.
   */
  private async plan(db: Db, customerId: string, d: { items: VisitItem[]; empties: number; cash: number; prices: Record<string, number>; offDay: boolean; cashAccount: string; moves?: boolean; depositPart?: number }) {
    const billed = d.items.map((i) => {
      if (d.prices[i.productId] == null) throw new BadRequestException('No price set for ' + i.productId + '.');
      return { productId: i.productId, qty: i.qty, rate: d.prices[i.productId] };
    });
    const filled19 = billed.filter((b) => b.productId === 'R19').reduce((s, b) => s + b.qty, 0);
    if (d.offDay && filled19 > 0) billed.push({ productId: 'OFF', qty: filled19, rate: d.prices.OFF ?? 0 });
    const products = await db.product.findMany({ where: { id: { in: billed.map((b) => b.productId) } } });
    if (products.some((p) => p.kind === 'GOODS')) throw new BadRequestException('Bottles and caps are sold at the branch counter.'); // they come out of the branch's stock
    const lines: LineInput[] = [], revenue: Record<string, number> = {};
    let bill = 0;
    for (const b of billed) {
      const amt = b.qty * b.rate; bill += amt;
      if (!amt) continue;
      const acc = products.find((p) => p.id === b.productId)?.revenueAccountCode || 'rev:bottles';
      revenue[acc] = (revenue[acc] || 0) + amt;
    }
    if (bill > 0) { lines.push({ account: 'ar:' + customerId, debit: bill }); for (const [acc, amt] of Object.entries(revenue)) lines.push({ account: acc, credit: amt }); }

    // bottles: the deposit due includes the bottles left with this entry
    const net = filled19 - Math.min(d.empties, filled19), extra = Math.max(0, d.empties - filled19);
    const waterBefore = await this.balance(db, 'ar:' + customerId), depositBefore = await this.bottles.summary(customerId, db);
    const depositDue = depositBefore.due + (d.moves === false ? 0 : net * (d.prices.DEP ?? 0));
    let split = DeliveriesService.split(d.cash, waterBefore + bill, depositDue);
    if (d.depositPart != null) {
      if (d.depositPart > d.cash) throw new BadRequestException('The deposit part cannot be more than the cash received.');
      const water = Math.min(d.cash - d.depositPart, Math.max(0, waterBefore + bill));
      split = { water, deposit: d.depositPart, advance: d.cash - d.depositPart - water };
    }
    if (d.cash > 0) {
      lines.push({ account: d.cashAccount, debit: d.cash });
      if (split.water + split.advance > 0) lines.push({ account: 'ar:' + customerId, credit: split.water + split.advance });
      if (split.deposit > 0) lines.push({ account: 'dep:' + customerId, credit: split.deposit });
    }
    return { billed, filled19, bill, net, extra, split, lines, waterBefore, depositDue };
  }

  // -------------------------------------------------------------- correcting a rider's entry (owner, admin)

  private async correctable(id: string) {
    const t = await this.prisma.transaction.findUnique({ where: { id }, include: { lines: { include: { account: { select: { code: true } } } } } });
    if (!t || !t.customerId || !t.createdById || !['sale', 'payment', 'empties'].includes(t.type) || t.status !== 'POSTED' || t.branchId && t.lockRole.startsWith('rep:') || (t.method && t.method !== 'cash')) throw new NotFoundException('This entry cannot be corrected here.');
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: t.customerId }, include: { area: { include: { branch: true } } } });
    const cash = t.lines.filter((l) => l.account.code.startsWith('cash:')).reduce((s, l) => s + l.debit - l.credit, 0);
    const closed = !!(await this.prisma.dayClose.findFirst({ where: { role: t.lockRole, date: t.postingDate, reopenedAt: null } }));
    return { t, c, d: t.data as any, cash, closed, date: fromDbDate(t.postingDate)! };
  }

  private seesArea(actor: Actor, c: { area: { branch: { isMaster: boolean } } | null }) { if (actor.role !== 'OWNER' && c.area?.branch.isMaster) throw new NotFoundException('Entry not found.'); }

  /** What the correction form starts from: the entry as it is, and the customer's balances with and without it. */
  async correctionForm(actor: Actor, id: string) {
    const { t, c, d, cash, closed, date } = await this.correctable(id);
    this.seesArea(actor, c);
    const own = (k: string) => t.lines.filter((l) => l.account.code === k + c.id).reduce((s, l) => s + l.debit - l.credit, 0);
    const [prices, products, water, dep, moves] = [await this.pricing.customerPrices(c.id, date), await this.prisma.product.findMany({ where: { kind: { in: ['BOTTLE', 'OPEN_WATER'] } }, orderBy: { sortOrder: 'asc' } }), await this.balance(this.prisma, 'ar:' + c.id), await this.bottles.summary(c.id), await this.prisma.bottleMove.findMany({ where: { transactionId: id } })];
    const items = (d.items ?? []) as { productId: string; qty: number; rate: number }[], net = d.netBottles ?? 0, shown = await noteCodes(this.prisma);
    return {
      id: t.id, ref: t.ref, date, createdAt: t.createdAt, by: t.createdBy, closed, customer: { id: c.id, name: c.name, number: c.number, creditLimit: c.creditLimit },
      items: products.filter((p) => p.active || items.some((i) => i.productId === p.id)).map((p) => ({ productId: p.id, name: p.name, qty: items.filter((i) => i.productId === p.id).reduce((s, i) => s + i.qty, 0), rate: items.find((i) => i.productId === p.id)?.rate ?? prices[p.id] ?? null })).filter((i) => i.rate != null),
      offRate: d.offDayBookingId ? items.find((i) => i.productId === 'OFF')?.rate ?? prices.OFF ?? 0 : 0, empties19: d.empties19 ?? 0, cash, depositPart: d.split?.deposit ?? 0, depositRate: prices.DEP ?? 0,
      bottlesDecided: moves.some((m) => m.kind === 'empties' && m.status !== 'PENDING'),
      without: { water: water - own('ar:'), bottles: dep.bottles - net, depositDue: dep.due - own('dep:') - net * (prices.DEP ?? 0) }, now: { water, bottles: dep.bottles, depositDue: dep.due },
      history: (d.history ?? []).map((h: any) => ({ at: h.at, by: h.editedBy ?? h.by, reason: h.reason ?? null, note: shown(h.note, 'sale'), amount: h.amount })).reverse(),
    };
  }

  /**
   * The owner or admin corrects a delivery or payment until the admin has closed that day. The entry keeps its number, date and time;
   * everything it did is worked out again as if the old version had never been posted. The old version stays in its history.
   */
  async correct(actor: Actor, id: string, input: { items: VisitItem[]; empties19: number; cash: number; depositPart?: number; reason: string }) {
    const why = String(input.reason ?? '').trim();
    if (why.length < 5) throw new BadRequestException('Write the reason for the change (a few words).');
    const items = (input.items ?? []).filter((i) => this.int(i.qty, 'Quantity') > 0 && i.productId !== 'OFF'), empties = this.int(input.empties19, 'Empties'), cash = this.int(input.cash, 'Cash');
    const first = await this.correctable(id);
    this.seesArea(actor, first.c);
    if (first.closed) throw new BadRequestException('That day is closed, so the entry is locked. The owner must reopen it first.');
    return this.prisma.$transaction(async (db) => {
      const { t, c, date } = first, holder = t.createdById!;
      await lockFor(db, 'cash:' + holder, 'customer:' + c.id, 'entry:' + id);
      const fresh = await db.transaction.findUniqueOrThrow({ where: { id } }), d = fresh.data as any;
      const free = async () => (await this.balance(db, 'cash:' + holder)) - ((await db.handover.aggregate({ where: { fromUserId: holder, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0);
      const heldBefore = await free();
      const q19 = (list: VisitItem[]) => list.filter((i) => i.productId === 'R19').reduce((s, i) => s + i.qty, 0);
      const decided = await db.bottleMove.findFirst({ where: { transactionId: id, kind: 'empties', status: { not: 'PENDING' } } }), sameBottles = q19(items) === q19(d.items ?? []) && empties === (d.empties19 ?? 0);
      if (decided && !sameBottles) throw new BadRequestException('The empties of this entry were already approved or rejected, so its 19L bottles and empties can no longer be changed.');
      await db.transactionLine.deleteMany({ where: { transactionId: id } });
      await db.pointsEntry.deleteMany({ where: { txId: id, kind: { in: ['earn', 'signup'] } } });
      if (!sameBottles) await db.bottleMove.deleteMany({ where: { transactionId: id } });

      const prices = { ...(await this.pricing.customerPrices(c.id, date, db)), ...Object.fromEntries((d.items ?? []).map((i: any) => [i.productId, i.rate])) };
      const p = await this.plan(db, c.id, { items, empties, cash, prices, offDay: !!d.offDayBookingId, cashAccount: 'cash:' + holder, moves: !sameBottles, depositPart: input.depositPart });
      const note = this.note(p.billed, empties, cash) || 'Entry cancelled by a correction';
      const { history = [], ...was } = d, version = { at: new Date().toISOString(), by: t.createdBy, editedBy: actor.name, reason: why, customerId: t.customerId, amount: fresh.amount, note: fresh.note, data: was };
      const data = { ...was, items: p.billed, empties19: empties, split: p.split, bill: p.bill, netBottles: p.net, extraEmpties: p.extra, history: [...history, version] };
      await db.transaction.update({ where: { id }, data: { type: items.length ? 'sale' : cash && !empties ? 'payment' : 'empties', amount: cash || p.bill || null, method: cash ? 'cash' : null, note, data } });
      const accounts = await db.account.findMany({ where: { code: { in: p.lines.map((l) => l.account) } } });
      await db.transactionLine.createMany({ data: p.lines.map((l) => ({ transactionId: id, accountId: accounts.find((x) => x.code === l.account)!.id, debit: l.debit ?? 0, credit: l.credit ?? 0, postingDate: t.postingDate })) });
      if (!sameBottles) await this.moveBottles(db, c.id, id, date, p.net, p.extra, holder);
      if (d.offDayBookingId) await db.offDayBooking.updateMany({ where: { id: d.offDayBookingId, status: { in: ['BOOKED', 'DELIVERED'] } }, data: p.filled19 ? { status: 'DELIVERED', deliveryTxId: id } : { status: 'BOOKED', deliveryTxId: null } });
      if (p.billed.length) await this.loyalty.earn(db, c.id, p.billed, date, id);
      const held = await free();
      if (held < 0 && held < heldBefore) throw new BadRequestException(`${t.createdBy} has already handed that cash over: this change leaves them ${pk(-held)} short.`);
      await this.notify.notify(c.id, 'adjust', `Correction to ${t.ref}: ${(await noteCodes(db))(note, 'sale')}`, db);
      await this.audit.log(actor, 'Entry corrected', `${t.ref} · ${c.number} · ${c.name}`, why, { before: version, after: { amount: cash || p.bill || null, note } }, db);
      return { ref: t.ref, bill: p.bill, split: p.split };
    });
  }

  private note(billed: VisitItem[], empties: number, cash: number) {
    return [billed.map((b) => `${b.qty} × ${b.productId}`).join(', '), empties ? `${empties} × 19L empties back` : '', cash ? `cash PKR ${cash}` : ''].filter(Boolean).join(' · ');
  }

  /** Bottles left with the customer; more empties than filled wait for the owner or admin. */
  private async moveBottles(db: Db, customerId: string, transactionId: string, date: string, net: number, extra: number, by: string) {
    const base = { customerId, transactionId, postingDate: toDbDate(date), createdById: by };
    if (net !== 0) await db.bottleMove.create({ data: { ...base, kind: 'delivery', qty: net } });
    if (extra > 0) await db.bottleMove.create({ data: { ...base, kind: 'empties', qty: -extra, status: 'PENDING', note: `${extra} more empties back than filled given` } });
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
    const { noQrCashLimit } = await this.riderRules();
    if (input.cash > noQrCashLimit) throw new BadRequestException(`Without a QR code you can take up to ${pk(noQrCashLimit)} in cash. Scan the customer's QR code to take more.`);
    const data = { items: input.items, empties19: input.empties19, noqr: { name: input.noqr?.name?.trim() || null, phone: input.noqr?.phone?.trim() || null }, pin: input.pin ?? null, allocatedTo: null };
    const note = 'No QR · ' + [input.items.map((i) => `${i.qty} × ${i.productId}`).join(', '), input.cash ? `cash PKR ${input.cash}` : ''].filter(Boolean).join(' · ');
    const { tx } = input.cash > 0
      ? await this.posting.post(actor, { type: 'noqrSale', postingDate: date, amount: input.cash, method: 'cash', note, data, clientId: input.clientId, lines: [{ account: 'cash:' + actor.id, debit: input.cash }, { account: 'noqr', credit: input.cash }] })
      : await this.posting.post(actor, { type: 'noqrSale', postingDate: date, note, data, clientId: input.clientId, lines: [], allowNoLines: true });
    return { duplicate: false, ref: tx.ref, id: tx.id, noqr: true, message: 'Saved. The admin will allocate it to the customer.' };
  }

  /** Rules for rider entries, set by the owner in Setup. */
  async riderRules(): Promise<{ noQrCashLimit: number }> {
    return { noQrCashLimit: 5000, ...((await this.prisma.appSetting.findUnique({ where: { key: 'rider' } }))?.value as object | undefined) };
  }

  async setRiderRules(actor: Actor, d: { noQrCashLimit: number }) {
    const before = await this.riderRules(), value = { noQrCashLimit: this.int(d.noQrCashLimit, 'The cash limit') };
    await this.prisma.appSetting.upsert({ where: { key: 'rider' }, update: { value, updatedById: actor.id }, create: { key: 'rider', value, updatedById: actor.id } });
    await this.audit.log(actor, 'Rider rules changed', `No-QR cash limit ${pk(value.noQrCashLimit)}`, null, { before, after: value });
    return value;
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
    await mayActOn(this.prisma, actor, c.id);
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

  async recordVisit(actor: Actor, d: { customerId: string; code: string; reason?: string; offDayBookingId?: string; date?: string }) {
    const REASONS: Record<string, string> = { 'not-home': 'Customer not at home', 'not-needed': 'Customer did not need water today', 'credit-limit': 'Balance over the credit limit' };
    const reason = d.code === 'other' ? String(d.reason || '').trim() : REASONS[d.code];
    if (!reason || reason.length < 3) throw new BadRequestException('Pick a reason (or write one).');
    const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
    if (!c) throw new NotFoundException('Customer not found.');
    const date = d.date ?? todayPk();
    if (date !== todayPk() && (actor.role === 'RIDER' || date > todayPk())) throw new BadRequestException('Pick a day up to today.');
    const v = await this.prisma.visit.create({ data: { customerId: c.id, byId: actor.id, date: toDbDate(date), code: d.code, reason, offDayBookingId: d.offDayBookingId ?? null } });
    return { id: v.id, reason };
  }

  // -------------------------------------------------------------- location

  /** The rider's app reports where he is while signed in. Blocking location does not stop deliveries. */
  async setLocation(actor: Actor, d: { status: 'ON' | 'BLOCKED' | 'UNAVAILABLE' | 'OFF'; lat?: number; lng?: number; accuracy?: number }) {
    if (d.status === 'ON' && (d.lat == null || d.lng == null)) throw new BadRequestException('The location is missing.');
    const before = await this.prisma.staffLocation.findUnique({ where: { userId: actor.id } });
    const data = { status: d.status, ...(d.status === 'ON' ? { lat: d.lat, lng: d.lng, accuracy: d.accuracy != null ? Math.round(d.accuracy) : null } : {}) };
    await this.prisma.staffLocation.upsert({ where: { userId: actor.id }, update: data, create: { userId: actor.id, ...data } });
    if (d.status === 'BLOCKED' && before?.status !== 'BLOCKED') await this.audit.log(actor, 'Location blocked', `${actor.name} blocked location in the rider app`);
    return { status: d.status };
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
        customer: { id: c.id, number: c.number, name: c.name, phone: c.phone, address: c.address, area: c.area?.name, pin: c.pinLat != null ? { lat: Number(c.pinLat), lng: Number(c.pinLng) } : null, creditLimit: c.creditLimit, overpayLimit: c.overpayLimit, prices: await this.pricing.customerPrices(c.id, date) }, // the app needs both to work without signal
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
    return { id: c.id, number: c.number, name: c.name, phone: c.phone, address: c.address, status: c.status, area: c.area?.name, creditLimit: c.creditLimit, overpayLimit: c.overpayLimit, prices, waterBalance: await this.balance(this.prisma, 'ar:' + c.id), bottles: dep.bottles, depositDue: dep.due };
  }

  async summary(actor: Actor, date = todayPk()) {
    const txs = await this.prisma.transaction.findMany({ where: { postingDate: toDbDate(date), createdById: actor.id, type: { in: ['sale', 'payment', 'empties', 'noqrSale'] } } });
    const cashBal = await this.balance(this.prisma, 'cash:' + actor.id);
    const inTransit = await this.prisma.handover.aggregate({ where: { fromUserId: actor.id, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } });
    const sum = (f: (t: any) => number) => txs.reduce((s, t) => s + f(t), 0);
    return {
      date, deliveries: txs.filter((t) => t.type === 'sale').length,
      bottles19Given: sum((t) => (t.data?.items || []).filter((i: any) => i.productId === 'R19').reduce((s: number, i: any) => s + i.qty, 0)),
      empties19Back: sum((t) => t.data?.empties19 || 0), cashToday: sum((t) => (t.method === 'cash' ? t.amount || 0 : 0)),
      cashWithMe: cashBal, handoverInTransit: inTransit._sum.amount ?? 0, cashFree: cashBal - (inTransit._sum.amount ?? 0),
    };
  }
}
