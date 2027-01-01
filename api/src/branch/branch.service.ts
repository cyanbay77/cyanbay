import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Customer, Prisma, Product, Transaction } from '../generated/prisma/client';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { lockFor, money } from '../common/lock';
import { AuditService } from '../audit/audit.service';
import { PostingService, LineInput } from '../ledger/posting.service';
import { LedgerService } from '../ledger/ledger.service';
import { PricingService } from '../setup/pricing.service';
import { BottlesService } from '../bottles/bottles.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { HandoversService } from '../handovers/handovers.service';
import { StockItem, StockService } from '../stock/stock.service';
import { StoreService } from '../store/store.service';
import { ReportsService } from '../reports/reports.service';
import { MoneyService } from '../money/money.service';
import { NotifyService } from '../notify/notify.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { applyAdjust, resolveBill } from './open-bill';

export interface SaleInput { customerId?: string | null; items: StockItem[]; cash: number; bill?: number; fallbackBill?: number }
export interface EditInput { customerId?: string | null; items?: StockItem[]; cash?: number; bill?: number; amount?: number; category?: string; note?: string }
export type LocationStatus = 'ON' | 'BLOCKED' | 'UNAVAILABLE' | 'OFF';

const LEDGER_DAYS = 90;
const OVERDUE_TEXT = 'Due to your overdue balance, we are sorry that we are not able to make the sale.';
/** What the rep may correct himself while his day is open. */
const EDITABLE = ['counterSale', 'bottleSale', 'payment', 'expense'];
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** A sale that is refused because of the customer, so it can be recorded after the entry itself is rolled back. */
class SaleBlocked extends BadRequestException { constructor(readonly customer: Customer, readonly why: 'credit' | 'deactivated', message: string) { super(message); } }

/**
 * The branch rep's counter: water refills at the branch's prices (the customer fills his own bottle, so no bottle moves), bottles and
 * caps from the branch's stock, cash collected from customers, 19L bottles rented out against a deposit and received back (waits for
 * owner/admin approval), and corrections of his own entries while his day is open.
 *
 * Customer cash always follows the default split: water bill, then deposit due, then advance.
 */
@Injectable()
export class BranchService {
  constructor(private prisma: PrismaService, private posting: PostingService, private ledgers: LedgerService, private pricing: PricingService, private bottles: BottlesService, private deliveries: DeliveriesService, private handovers: HandoversService,
    private stock: StockService, private store: StoreService, private reports: ReportsService, private moneys: MoneyService, private audit: AuditService, private notify: NotifyService, private loyalty: LoyaltyService) {}

  private branchOf(actor: Actor) {
    if (!actor.branchId) throw new ForbiddenException('No branch is set for you. Ask the owner.');
    return actor.branchId;
  }

  private async balance(db: Db, code: string) { return this.ledgers.balance(code, undefined, db); }

  /** Cash the rep holds: his ledger less what he has sent and nobody has accepted yet. */
  private async cashOf(actor: Actor, db: Db = this.prisma) {
    const balance = await this.balance(db, 'cash:' + actor.id), inTransit = await this.handovers.cashInTransit(actor.id, db);
    return { balance, inTransit, inHand: balance - inTransit };
  }

  // ------------------------------------------------------------------ location

  /** The rep's app reports where he is while signed in. While he blocks it, nothing can be recorded. */
  async setLocation(actor: Actor, d: { status: LocationStatus; lat?: number; lng?: number; accuracy?: number }) {
    if (d.status === 'ON' && (d.lat == null || d.lng == null)) throw new BadRequestException('The location is missing.');
    const before = await this.prisma.staffLocation.findUnique({ where: { userId: actor.id } });
    const data = { status: d.status, ...(d.status === 'ON' ? { lat: d.lat, lng: d.lng, accuracy: d.accuracy != null ? Math.round(d.accuracy) : null } : {}) };
    await this.prisma.staffLocation.upsert({ where: { userId: actor.id }, update: data, create: { userId: actor.id, ...data } });
    if (d.status === 'BLOCKED' && before?.status !== 'BLOCKED') await this.audit.log(actor, 'Location blocked', `${actor.name} blocked location in the branch app`);
    return { status: d.status };
  }

  private async needLocation(actor: Actor) {
    if ((await this.prisma.staffLocation.findUnique({ where: { userId: actor.id } }))?.status === 'BLOCKED') throw new ForbiddenException('Location is blocked. Allow location for this site, then try again.');
  }

  // ------------------------------------------------------------------ prices and customer checks

  private async rates(db: Db, branchId: string, customerId: string | null, date: string) {
    const [goods, counter, goodsProducts] = await Promise.all([
      this.pricing.goodsPrices(branchId, customerId, date, db),
      this.pricing.counterPrices(branchId, customerId, date, db),
      db.product.findMany({ where: { kind: 'GOODS', active: true } }),
    ]);
    return { ...counter, ...Object.fromEntries(goodsProducts.filter((p) => goods[p.id] != null).map((p) => [p.id, goods[p.id]])) } as Record<string, number>;
  }

  /** Why nothing can be sold to this customer right now, or null. */
  private blockOf(c: Customer, water: number): { why: 'credit' | 'deactivated' | 'pending'; message: string } | null {
    if (c.status === 'PENDING' || c.status === 'REJECTED') return { why: 'pending', message: `${c.name} is waiting for owner approval.` };
    if (c.status === 'DEACTIVATED') return { why: 'deactivated', message: `${c.name} is deactivated. Payments and bottle returns only; no sale.` };
    if (water > c.creditLimit) return { why: 'credit', message: `${c.name} owes ${money(water)}, over the credit limit of ${money(c.creditLimit)}. No sale until paid.` };
    return null;
  }

  private async customer(db: Db, id: string) {
    const c = await db.customer.findUnique({ where: { id } });
    if (!c || c.status === 'REJECTED') throw new BadRequestException('Customer not found.');
    if (c.status === 'PENDING') throw new BadRequestException(`${c.name} is waiting for owner approval.`);
    return c;
  }

  /** The owner sees refused sales in the audit trail; a customer over his limit is told once a day. */
  private async recordBlocked(actor: Actor, c: Customer, why: 'credit' | 'deactivated') {
    const since = new Date(todayPk() + 'T00:00:00+05:00'), target = `${c.number} · ${c.name} · ${c.phone}`;
    if (why === 'credit' && !(await this.prisma.notification.findFirst({ where: { customerId: c.id, text: OVERDUE_TEXT, createdAt: { gte: since } } }))) await this.notify.notify(c.id, 'alert', OVERDUE_TEXT);
    const action = why === 'credit' ? 'Sale refused: over the credit limit' : 'Sale refused: deactivated customer';
    if (!(await this.prisma.auditLog.findFirst({ where: { action, target, at: { gte: since } } }))) await this.audit.log(actor, action, target);
  }

  /** The app calls this when it stops a sale before it is sent, so the owner and the customer still hear about it. */
  async blockedSale(actor: Actor, customerId: string) {
    this.branchOf(actor);
    const c = await this.customer(this.prisma, customerId);
    const b = this.blockOf(c, await this.balance(this.prisma, 'ar:' + c.id));
    if (b && b.why !== 'pending') await this.recordBlocked(actor, c, b.why);
    return { blocked: b?.message ?? null };
  }

  /** A scanned or picked customer with his balances and what he pays at this branch. */
  async customerView(actor: Actor, number: string) {
    const branchId = this.branchOf(actor);
    const base = await this.deliveries.byNumber(number);
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: base.id } });
    const b = this.blockOf(c, base.waterBalance);
    const pending = -(await this.prisma.bottleMove.aggregate({ where: { customerId: c.id, status: 'PENDING', kind: 'return' }, _sum: { qty: true } }))._sum.qty! || 0;
    return { ...base, idn: c.idn, overpayLimit: c.overpayLimit, rates: await this.rates(this.prisma, branchId, c.id, todayPk()), depositRate: base.prices.DEP ?? 0, returnsWaiting: pending, blocked: b?.message ?? null };
  }

  // ------------------------------------------------------------------ sales

  /** Checks a sale against the books as they are inside `db` and works out its lines. */
  private async planSale(db: Db, actor: Actor, branchId: string, date: string, d: SaleInput) {
    const qty = new Map<string, number>();
    for (const i of d.items ?? []) {
      if (!Number.isInteger(i.qty) || i.qty < 0) throw new BadRequestException('Use whole numbers.');
      if (i.qty) qty.set(i.productId, (qty.get(i.productId) ?? 0) + i.qty);
    }
    if (!qty.size) throw new BadRequestException('Enter what was filled or sold.');
    if (!Number.isInteger(d.cash) || d.cash < 0) throw new BadRequestException('Cash must be a whole number, 0 or more.');
    const products = await db.product.findMany({ where: { id: { in: [...qty.keys()] }, active: true } });
    const goods = products.filter((p) => p.kind === 'GOODS'), water = products.filter((p) => p.kind === 'BOTTLE' || p.kind === 'OPEN_WATER');
    if (goods.length + water.length !== qty.size) throw new BadRequestException('This is not sold at the counter.');
    if (goods.length && water.length) throw new BadRequestException('Record the refill and the bottles sold as two entries.');
    const type = goods.length ? 'bottleSale' : 'counterSale';

    const c = d.customerId ? await this.customer(db, d.customerId) : null;
    const rates = await this.rates(db, branchId, c?.id ?? null, date), revenue: Record<string, number> = {};
    const items = [...qty].map(([productId, q]) => ({ productId, qty: q, rate: rates[productId], product: products.find((p) => p.id === productId)! }));
    let listBill = 0;
    for (const i of items) {
      if (i.rate == null) throw new BadRequestException(`No counter price for ${i.product.name}.`);
      const amt = i.qty * i.rate, acc = i.product.revenueAccountCode || 'rev:bottles';
      listBill += amt;
      if (amt) revenue[acc] = (revenue[acc] ?? 0) + amt;
    }
    const openQty = qty.get('OPEN') ?? 0;
    const bill = resolveBill(listBill, openQty, d.bill, d.fallbackBill);
    applyAdjust(revenue, bill - listBill, items.find((i) => i.productId === 'OPEN')?.product.revenueAccountCode || 'rev:open');
    if (!bill) throw new BadRequestException('There is nothing to charge.');
    const credits: LineInput[] = Object.entries(revenue).map(([account, credit]) => ({ account, credit }));
    let lines: LineInput[], split = null as ReturnType<typeof DeliveriesService.split> | null;
    if (!c) {
      if (d.cash !== bill) throw new BadRequestException(`Walk-in customers pay exactly PKR ${bill}.`);
      lines = [{ account: 'cash:' + actor.id, debit: bill }, ...credits];
    } else {
      const owed = await this.balance(db, 'ar:' + c.id), block = this.blockOf(c, owed);
      if (block) throw new SaleBlocked(c, block.why as 'credit' | 'deactivated', block.message);
      DeliveriesService.checkMost(c, d.cash, owed + bill);
      lines = [{ account: 'ar:' + c.id, debit: bill }, ...credits];
      if (d.cash) { split = DeliveriesService.split(d.cash, owed + bill, (await this.bottles.summary(c.id, db)).due); lines.push(...this.cashLines(actor, c, d.cash, split)); }
    }
    const tracked = items.filter((i) => i.product.trackStock && i.product.kind === 'GOODS').map((i) => ({ productId: i.productId, qty: i.qty, name: i.product.name }));
    if (tracked.length) { await lockFor(db, 'stock:' + branchId); await this.stock.requireFree(branchId, tracked, db); }
    const billed = items.map(({ productId, qty: q, rate }) => ({ productId, qty: q, rate }));
    const note = type === 'counterSale' ? billed.map((b) => `${b.qty} × ${b.productId}`).join(', ') : items.map((i) => `${i.qty} × ${i.product.name}`).join(', ');
    return { type, c, bill, cash: c ? d.cash : bill, split, lines, tracked, note, items: billed,
      text: items.map((i) => (i.productId === 'OPEN' ? `${i.qty} L open water` : i.productId === 'R19' ? `${i.qty} × 19L` : i.productId === 'R13' ? `${i.qty} × 13L` : `${i.qty} × ${i.product.name}`)).join(', '),
      data: { items: billed, bill, listBill, adjust: bill - listBill, cash: c ? d.cash : bill, split, walkIn: !c } };
  }

  private cashLines(actor: Actor, c: { id: string }, cash: number, split: { water: number; deposit: number; advance: number }): LineInput[] {
    return [{ account: 'cash:' + actor.id, debit: cash }, ...(split.water + split.advance ? [{ account: 'ar:' + c.id, credit: split.water + split.advance }] : []), ...(split.deposit ? [{ account: 'dep:' + c.id, credit: split.deposit }] : [])];
  }

  /** Counter sale: water refills, or bottles and caps from the branch's stock. */
  async sale(actor: Actor, d: SaleInput & { clientId?: string }) {
    const branchId = this.branchOf(actor), date = todayPk();
    await this.needLocation(actor);
    try {
      return await this.prisma.$transaction(async (db) => {
        if (d.customerId) await lockFor(db, 'customer:' + d.customerId);
        if (d.clientId) { const dup: any = await db.transaction.findUnique({ where: { clientId: d.clientId } }); if (dup) return { ref: dup.ref, duplicate: true, bill: dup.data?.bill ?? 0, split: dup.data?.split ?? null }; }
        const p = await this.planSale(db, actor, branchId, date, d);
        const { tx } = await this.posting.postWith(db, actor, { type: p.type, postingDate: date, branchId, customerId: p.c?.id ?? null, amount: p.cash || p.bill, method: p.cash ? 'cash' : null, clientId: d.clientId, note: p.note, data: p.data, lines: p.lines });
        if (p.tracked.length) await this.stock.move(db, tx.id, date, branchId, p.tracked, -1);
        if (p.c) {
          await this.notify.notify(p.c.id, 'delivery', `${p.type === 'counterSale' ? 'Branch refill' : 'Bought at the branch'}: ${p.text} · ${money(p.bill)}${p.cash ? ` · paid ${money(p.cash)} cash` : ''}`, db);
          await this.loyalty.earn(db, p.c.id, p.items, date, tx.id);
        }
        return { ref: tx.ref, duplicate: false, bill: p.bill, split: p.split };
      });
    } catch (e) {
      if (e instanceof SaleBlocked) await this.recordBlocked(actor, e.customer, e.why);
      throw e;
    }
  }

  // ------------------------------------------------------------------ cash collected from a customer

  private async planPayment(db: Db, actor: Actor, customerId: string, amount: number) {
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('Enter the cash received in whole rupees.');
    const c = await this.customer(db, customerId), owed = await this.balance(db, 'ar:' + c.id);
    const { due } = await this.bottles.summary(c.id, db);
    DeliveriesService.checkMost(c, amount, owed, due);
    const split = DeliveriesService.split(amount, owed, due);
    return { c, split, lines: this.cashLines(actor, c, amount, split), data: { split, channel: 'branch' }, note: 'Cash at the branch' };
  }

  async payment(actor: Actor, d: { customerId: string; amount: number; clientId?: string }) {
    const branchId = this.branchOf(actor), date = todayPk();
    await this.needLocation(actor);
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'customer:' + d.customerId);
      const p = await this.planPayment(db, actor, d.customerId, d.amount);
      const { tx, duplicate } = await this.posting.postWith(db, actor, { type: 'payment', postingDate: date, branchId, customerId: p.c.id, amount: d.amount, method: 'cash', clientId: d.clientId, note: p.note, data: p.data, lines: p.lines });
      if (!duplicate) await this.notify.notify(p.c.id, 'payment', `Paid ${money(d.amount)} cash at the branch`, db);
      return { ref: tx.ref, duplicate, split: p.split };
    });
  }

  // ------------------------------------------------------------------ rentals

  /** Rent out 19L bottles: bottles go to the customer and the deposit is taken in cash. */
  async rentOut(actor: Actor, d: { customerId: string; qty: number; cash?: number }) {
    const branchId = this.branchOf(actor), date = todayPk();
    await this.needLocation(actor);
    if (!Number.isInteger(d.qty) || d.qty < 1) throw new BadRequestException('Enter the number of bottles.');
    const c = await this.customer(this.prisma, d.customerId);
    if (c.status === 'DEACTIVATED') { await this.recordBlocked(actor, c, 'deactivated'); throw new BadRequestException(`${c.name} is deactivated. Payments and bottle returns only; no sale.`); }
    const rate = (await this.pricing.customerPrices(c.id, date)).DEP ?? 0;
    const cash = d.cash ?? d.qty * rate;
    if (!Number.isInteger(cash) || cash < 0) throw new BadRequestException('Enter the deposit received.');
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'customer:' + c.id);
      // more than the deposit due would become refundable without any bottle coming back
      const most = Math.max(0, (await this.bottles.summary(c.id, db)).due + d.qty * rate);
      if (cash > most) throw new BadRequestException(`At most ${money(most)} can be taken: the bottle deposit due.`);
      const { tx } = await this.posting.postWith(db, actor, { type: 'rental', postingDate: date, branchId, customerId: c.id, amount: cash, method: 'cash', note: `${d.qty} × 19L rented out`, data: { qty: d.qty, rate },
        lines: cash > 0 ? [{ account: 'cash:' + actor.id, debit: cash }, { account: 'dep:' + c.id, credit: cash }] : [], allowNoLines: true });
      await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'rental', qty: d.qty, createdById: actor.id } });
      await this.notify.notify(c.id, 'rental', `${d.qty} × 19L bottle${d.qty > 1 ? 's' : ''} rented · deposit ${money(d.qty * rate)}, paid ${money(cash)}`, db);
      await this.audit.log(actor, 'Bottles rented out', `${c.number} · ${c.name} · ${d.qty} × 19L · deposit PKR ${cash}`, null, {}, db);
      return { ref: tx.ref, depositNeeded: d.qty * rate, depositReceived: cash };
    });
  }

  /** Wallet credit the branch may pay out: refundable deposit first, then any water advance. Never more than that, so the wallet stays at 0 or above. */
  private walletCredit(water: number, depositDue: number) {
    const refundable = Math.max(0, -depositDue), advance = Math.max(0, -water);
    return { refundable, advance, available: refundable + advance };
  }

  private giveLines(actor: Actor, c: { id: string }, deposit: number, advance: number): LineInput[] {
    return [...(deposit ? [{ account: 'dep:' + c.id, debit: deposit }] : []), ...(advance ? [{ account: 'ar:' + c.id, debit: advance }] : []), { account: 'cash:' + actor.id, credit: deposit + advance }];
  }

  /** Pays cash out of the rep's hand against the customer's deposit: never more than is refundable, i.e. released by approved returns. */
  private async payRefund(db: Db, actor: Actor, c: Customer, amount: number, clientId?: string) {
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('Enter the cash given in whole rupees.');
    await lockFor(db, 'cash:' + actor.id);
    const refundable = Math.max(0, -(await this.bottles.summary(c.id, db)).due);
    if (amount > refundable) throw new BadRequestException(refundable ? `Only ${money(refundable)} of ${c.name}'s deposit can be given back.` : `${c.name} has no approved deposit to give back. Cash can be given once the owner or admin approves the bottle return.`);
    const { inHand } = await this.cashOf(actor, db);
    if (amount > inHand) throw new BadRequestException(`You hold only ${money(Math.max(0, inHand))}. You can't give more than the cash with you.`);
    const { tx } = await this.posting.postWith(db, actor, { type: 'refund', postingDate: todayPk(), branchId: this.branchOf(actor), customerId: c.id, amount, method: 'cash', clientId, note: 'Cash given at the branch', data: { split: { deposit: amount, advance: 0 } }, lines: this.giveLines(actor, c, amount, 0) });
    await this.notify.notify(c.id, 'payment', `Bottle deposit returned: ${money(amount)} cash at the branch`, db);
    await this.audit.log(actor, 'Deposit refunded in cash', `${c.number} · ${c.name} · PKR ${amount}`, null, {}, db);
    return tx;
  }

  /** Cash give: pay the customer's wallet (approved deposit, then water advance). The wallet cannot go below 0. */
  private async payWallet(db: Db, actor: Actor, c: Customer, amount: number, clientId?: string) {
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('Enter the cash given in whole rupees.');
    await lockFor(db, 'cash:' + actor.id);
    const water = await this.balance(db, 'ar:' + c.id), due = (await this.bottles.summary(c.id, db)).due;
    const { refundable, available } = this.walletCredit(water, due);
    if (amount > available) {
      if (available) throw new BadRequestException(`Only ${money(available)} can be given. ${c.name}'s wallet cannot go below PKR 0.`);
      const waiting = -((await db.bottleMove.aggregate({ where: { customerId: c.id, status: 'PENDING', kind: 'return' }, _sum: { qty: true } }))._sum.qty ?? 0);
      throw new BadRequestException(waiting ? `${c.name} has no wallet balance to give back. Cash can be given once the owner or admin approves the bottle return.` : `${c.name} has no wallet balance to give back.`);
    }
    const { inHand } = await this.cashOf(actor, db);
    if (amount > inHand) throw new BadRequestException(`You hold only ${money(Math.max(0, inHand))}. You can't give more than the cash with you.`);
    const deposit = Math.min(amount, refundable), fromAdvance = amount - deposit;
    const waterAfter = water + fromAdvance, depositAfter = due + deposit;
    const { tx } = await this.posting.postWith(db, actor, { type: 'refund', postingDate: todayPk(), branchId: this.branchOf(actor), customerId: c.id, amount, method: 'cash', clientId, note: 'Cash given at the branch', data: { split: { deposit, advance: fromAdvance }, walletAfter: Math.max(0, -waterAfter) + Math.max(0, -depositAfter) }, lines: this.giveLines(actor, c, deposit, fromAdvance) });
    const parts = [deposit ? `deposit ${money(deposit)}` : '', fromAdvance ? `advance ${money(fromAdvance)}` : ''].filter(Boolean).join(', ');
    await this.notify.notify(c.id, 'payment', `Cash given: ${money(amount)} at the branch${parts ? ` (${parts})` : ''}`, db);
    await this.audit.log(actor, 'Cash given from wallet', `${c.number} · ${c.name} · PKR ${amount}`, null, {}, db);
    return { tx, split: { deposit, advance: fromAdvance }, walletAfter: Math.max(0, -waterAfter) + Math.max(0, -depositAfter) };
  }

  /** Cash give: the customer's wallet paid back in cash, never more than the wallet holds. */
  async refund(actor: Actor, d: { customerId: string; amount: number; clientId?: string }) {
    this.branchOf(actor);
    await this.needLocation(actor);
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'customer:' + d.customerId);
      const dup = d.clientId ? await db.transaction.findUnique({ where: { clientId: d.clientId } }) : null;
      if (dup) return { ref: dup.ref, duplicate: true, split: (dup.data as any)?.split ?? null, walletAfter: (dup.data as any)?.walletAfter ?? null };
      const paid = await this.payWallet(db, actor, await this.customer(db, d.customerId), d.amount, d.clientId);
      return { ref: paid.tx.ref, duplicate: false, split: paid.split, walletAfter: paid.walletAfter };
    });
  }

  /**
   * Rented bottles brought back to the branch: waits for owner/admin approval (bottles and deposit amount). These bottles release nothing
   * until then, so `cash` can only pay what earlier approved returns left refundable; it is an entry of its own.
   */
  async rentalReturn(actor: Actor, d: { customerId: string; qty: number; cash?: number; clientId?: string }) {
    const branchId = this.branchOf(actor), date = todayPk();
    await this.needLocation(actor);
    if (!Number.isInteger(d.qty) || d.qty < 1) throw new BadRequestException('Enter the number of bottles.');
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, 'customer:' + d.customerId);
      const dup = d.clientId ? await db.transaction.findUnique({ where: { clientId: d.clientId } }) : null;
      if (dup) return { ref: dup.ref, refundRef: null, duplicate: true, message: 'Already saved.' };
      const c = await this.customer(db, d.customerId);
      const waiting = -((await db.bottleMove.aggregate({ where: { customerId: c.id, status: 'PENDING', kind: 'return' }, _sum: { qty: true } }))._sum.qty ?? 0);
      const has = Math.max(0, (await this.bottles.summary(c.id, db)).bottles - waiting);
      if (d.qty > has) throw new BadRequestException(`${c.name} has only ${has} × 19L bottles${waiting ? ` (${waiting} more wait for approval)` : ''}.`);
      const { tx } = await this.posting.postWith(db, actor, { type: 'bottlesBack', postingDate: date, branchId, customerId: c.id, note: `${d.qty} × 19L received back at the branch`, clientId: d.clientId, data: { qty: d.qty }, lines: [], allowNoLines: true });
      await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'return', qty: -d.qty, status: 'PENDING', createdById: actor.id, note: 'Rented bottles returned at the branch' } });
      const paid = d.cash ? await this.payRefund(db, actor, c, d.cash) : null;
      return { ref: tx.ref, refundRef: paid?.ref ?? null, duplicate: false, message: `${d.qty} × 19L received. Sent to the owner or admin to approve; the customer's bottles and deposit change once approved.` };
    });
  }

  async expense(actor: Actor, d: { amount: number; category: string; note: string; clientId?: string }) {
    this.branchOf(actor);
    await this.needLocation(actor);
    return this.moneys.cashExpense(actor, d);
  }

  // ------------------------------------------------------------------ correcting an entry

  /**
   * The rep corrects his own sale, payment or expense while that day is open. The entry keeps its number, date and time; its lines,
   * stock and points are worked out again with the same checks as a new entry, as if the old version had never been posted.
   * The old version stays in the entry's history and in the audit trail.
   */
  async edit(actor: Actor, id: string, d: EditInput) {
    const branchId = this.branchOf(actor);
    await this.needLocation(actor);
    const t = await this.prisma.transaction.findUnique({ where: { id } });
    if (!t || t.createdById !== actor.id) throw new NotFoundException('Entry not found.');
    if (!EDITABLE.includes(t.type) || t.status !== 'POSTED') throw new BadRequestException('This entry cannot be edited.');
    const date = fromDbDate(t.postingDate)!;
    if (await this.isClosed(actor, date)) throw new BadRequestException('This day is closed, so the entry can no longer be edited.');
    try {
      return await this.prisma.$transaction(async (db) => {
        await lockFor(db, 'cash:' + actor.id, ...[t.customerId, d.customerId].filter(Boolean).map((x) => 'customer:' + x));
        const before = await this.cashOf(actor, db);
        await db.transactionLine.deleteMany({ where: { transactionId: id } });
        await db.stockMove.deleteMany({ where: { transactionId: id } });
        await db.pointsEntry.deleteMany({ where: { txId: id, kind: { in: ['earn', 'signup'] } } });

        let next: { customerId: string | null; amount: number; method: string | null; note: string; data: object; lines: LineInput[]; what: string };
        if (t.type === 'expense') {
          const e = await this.moneys.planExpense(actor, { amount: d.amount ?? t.amount ?? 0, category: d.category ?? (t.data as any).category, note: d.note ?? t.note ?? '' }, db);
          next = { customerId: null, amount: e.amount, method: 'cash', note: e.note, data: e.data, lines: e.lines, what: `${money(e.amount)} expense · ${e.note}` };
        } else if (t.type === 'payment') {
          const amount = d.amount ?? t.amount ?? 0, p = await this.planPayment(db, actor, d.customerId ?? t.customerId!, amount);
          next = { customerId: p.c.id, amount, method: 'cash', note: p.note, data: p.data, lines: p.lines, what: `${money(amount)} cash from ${p.c.name}` };
        } else {
          const old = t.data as any;
          const p = await this.planSale(db, actor, branchId, date, { customerId: d.customerId === undefined ? t.customerId : d.customerId, items: d.items ?? old.items, cash: d.cash ?? old.cash ?? 0, bill: d.bill, fallbackBill: old.bill });
          if (p.type !== t.type) throw new BadRequestException('Record the refill and the bottles sold as two entries.');
          if (p.tracked.length) await this.stock.move(db, id, date, branchId, p.tracked, -1);
          if (p.c) await this.loyalty.earn(db, p.c.id, p.items, date, id);
          next = { customerId: p.c?.id ?? null, amount: p.cash || p.bill, method: p.cash ? 'cash' : null, note: p.note, data: p.data, lines: p.lines, what: `${p.text} · ${money(p.bill)}${p.c ? ` · paid ${money(p.cash)} · ${p.c.name}` : ''}` };
        }
        const { history = [], ...was } = t.data as any;
        const version = { at: new Date().toISOString(), by: actor.name, customerId: t.customerId, amount: t.amount, note: t.note, data: was };
        const accounts = await db.account.findMany({ where: { code: { in: next.lines.map((l) => l.account) } } });
        await db.transaction.update({ where: { id }, data: { customerId: next.customerId, amount: next.amount, method: next.method, note: next.note, data: { ...next.data, history: [...history, version] } as Prisma.InputJsonValue } });
        await db.transactionLine.createMany({ data: next.lines.map((l) => ({ transactionId: id, accountId: accounts.find((a) => a.code === l.account)!.id, debit: l.debit ?? 0, credit: l.credit ?? 0, postingDate: t.postingDate })) });
        const after = await this.cashOf(actor, db);
        if (after.inHand < 0 && after.inHand < before.inHand) throw new BadRequestException(`You have already spent or handed over that cash: this change leaves you ${money(-after.inHand)} short.`);
        if (t.customerId && t.customerId !== next.customerId) await this.notify.notify(t.customerId, 'adjust', `Correction: ${t.ref} was not yours and was removed from your account.`, db);
        if (next.customerId) await this.notify.notify(next.customerId, 'adjust', `Correction to ${t.ref}: ${next.what}`, db);
        await this.audit.log(actor, 'Entry edited', t.ref, null, { before: version, after: { customerId: next.customerId, amount: next.amount, note: next.note } }, db);
        return { ref: t.ref };
      });
    } catch (e) {
      if (e instanceof SaleBlocked) await this.recordBlocked(actor, e.customer, e.why);
      throw e;
    }
  }

  // ------------------------------------------------------------------ what the app shows

  private async isClosed(actor: Actor, date: string) { return !!(await this.prisma.dayClose.findFirst({ where: { role: 'rep:' + actor.id, date: toDbDate(date), reopenedAt: null } })); }

  async home(actor: Actor) {
    const branchId = this.branchOf(actor), date = todayPk();
    const [branch, cash, rates, products, sales, location, closed, waiting] = await Promise.all([
      this.prisma.branch.findUniqueOrThrow({ where: { id: branchId } }), this.cashOf(actor), this.rates(this.prisma, branchId, null, date), this.counterProducts(),
      this.prisma.transaction.findMany({ where: { createdById: actor.id, postingDate: toDbDate(date), type: { in: ['counterSale', 'bottleSale'] }, status: 'POSTED' }, select: { data: true } }),
      this.prisma.staffLocation.findUnique({ where: { userId: actor.id } }), this.isClosed(actor, date), this.handovers.list(actor, { status: 'OPEN' }),
    ]);
    const free = await this.stock.free(branchId);
    return {
      date, branch: { id: branch.id, name: branch.name, hasMeter: branch.hasMeter }, closed, cash, salesToday: sales.reduce((s, t: any) => s + (t.data?.bill ?? 0), 0), toAccept: waiting.filter((h) => h.canAccept).length, location: location?.status ?? null,
      products: products.map((p) => ({ id: p.id, name: p.name, group: p.kind === 'GOODS' ? 'sell' : 'refill', price: rates[p.id] ?? null, stock: p.kind === 'GOODS' && p.trackStock ? free[p.id] ?? 0 : null })),
    };
  }

  private counterProducts(): Promise<Product[]> { return this.prisma.product.findMany({ where: { active: true, kind: { in: ['BOTTLE', 'OPEN_WATER', 'GOODS'] } }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }); }

  /** Entries with what each did to the rep's cash. `lines` are the ones on his cash account. */
  private async view(actor: Actor, txs: Transaction[], opening: number) {
    const ids = txs.map((t) => t.id), acc = 'cash:' + actor.id;
    const lines = await this.prisma.transactionLine.findMany({ where: { transactionId: { in: ids }, account: { code: acc } } });
    const people = await this.prisma.customer.findMany({ where: { id: { in: txs.map((t) => t.customerId).filter(Boolean) as string[] } }, select: { id: true, name: true, number: true } });
    const settled = await this.prisma.handover.findMany({ where: { transactionId: { in: ids } } });
    const users = await this.prisma.user.findMany({ where: { id: { in: settled.flatMap((h) => [h.fromUserId, h.toUserId]).filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const closes = await this.prisma.dayClose.findMany({ where: { role: { in: [...new Set(txs.map((t) => t.lockRole))] }, reopenedAt: null } });
    let run = opening;
    return txs.map((t) => {
      const move = lines.filter((l) => l.transactionId === t.id).reduce((s, l) => s + l.debit - l.credit, 0), d = t.data as any, date = fromDbDate(t.postingDate)!;
      run += move;
      const c = people.find((p) => p.id === t.customerId), h = settled.find((x) => x.transactionId === t.id);
      const other = c ? c.name : h ? (h.fromUserId === actor.id ? (h.toAccount === 'jazz' ? 'JazzCash account · 0332 2683353' : h.toAccount === 'bank' ? 'Bank account' : users.find((u) => u.id === h.toUserId)?.name ?? '') : users.find((u) => u.id === h.fromUserId)?.name ?? '') : t.type === 'counterSale' || t.type === 'bottleSale' ? 'Walk-in customer' : '';
      const locked = closes.some((x) => x.role === t.lockRole && fromDbDate(x.date) === date);
      return {
        id: t.id, ref: t.ref, type: t.type, note: t.note, other, date, createdAt: t.createdAt, amount: t.type === 'counterSale' || t.type === 'bottleSale' ? d.bill ?? t.amount : t.amount, paid: d.cash ?? null, move, balance: run, locked, edited: !!d.history?.length,
        edit: !locked && t.createdById === actor.id && EDITABLE.includes(t.type) ? { customer: c?.number ?? null, items: d.items ?? null, cash: d.cash ?? 0, bill: d.bill ?? t.amount, amount: t.amount, category: d.category ?? null, note: t.note } : null,
      };
    });
  }

  private async openingOn(actor: Actor, date: string) { return this.ledgers.balance('cash:' + actor.id, addDays(date, -1)); }

  /** Everything recorded today: by the rep, or by someone else on his cash (e.g. an accepted handover). Newest first. */
  async entries(actor: Actor) {
    const date = todayPk(), opening = await this.openingOn(actor, date);
    const txs = await this.prisma.transaction.findMany({ where: { postingDate: toDbDate(date), status: 'POSTED', OR: [{ createdById: actor.id }, { lines: { some: { account: { code: 'cash:' + actor.id } } } }] }, orderBy: [{ createdAt: 'asc' }, { ref: 'asc' }] });
    const rows = await this.view(actor, txs, opening);
    return { date, opening, salesToday: rows.filter((r) => r.type === 'counterSale' || r.type === 'bottleSale').reduce((s, r) => s + (r.amount ?? 0), 0), count: rows.length, rows: rows.reverse() };
  }

  private range(from?: string, to?: string) {
    const today = todayPk(), min = addDays(today, -LEDGER_DAYS), clamp = (d: string) => (d < min ? min : d > today ? today : d);
    const t = clamp(to && isIsoDate(to) ? to : today), f = clamp(from && isIsoDate(from) ? from : today.slice(0, 8) + '01');
    if (f > t) throw new BadRequestException('The start date is after the end date.');
    return { from: f, to: t, min, max: today };
  }

  /** The rep's cash between two dates (up to 90 days back), oldest first. */
  async ledger(actor: Actor, from?: string, to?: string) {
    const r = this.range(from, to), opening = await this.openingOn(actor, r.from);
    const txs = await this.prisma.transaction.findMany({ where: { postingDate: { gte: toDbDate(r.from), lte: toDbDate(r.to) }, status: 'POSTED', lines: { some: { account: { code: 'cash:' + actor.id } } } }, orderBy: [{ postingDate: 'asc' }, { createdAt: 'asc' }, { ref: 'asc' }] });
    const rows = await this.view(actor, txs, opening);
    return { ...r, opening, closing: rows.length ? rows[rows.length - 1].balance : opening, inTransit: (await this.cashOf(actor)).inTransit, rows };
  }

  /** The branch's stock between two dates (up to 90 days back), oldest first. */
  async stockLedger(actor: Actor, from?: string, to?: string) {
    const r = this.range(from, to);
    return { ...r, ...(await this.stock.ledger(actor, this.branchOf(actor), r.from, r.to)) };
  }

  /** What the day close needs: expected cash and stock, the meter and litres sold, and the last day closed. */
  async closeInfo(actor: Actor) {
    const branchId = this.branchOf(actor), date = todayPk(), role = 'rep:' + actor.id;
    const branch = await this.prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
    const latest = await this.prisma.dayClose.findFirst({ where: { role, date: toDbDate(date) }, orderBy: { closedAt: 'desc' } });
    const last = await this.prisma.dayClose.findFirst({ where: { role, reopenedAt: null }, orderBy: { date: 'desc' } });
    const [have, sent] = [await this.stock.free(branchId), await this.stock.inTransit(branchId)];
    return {
      date, closed: !!latest && !latest.reopenedAt, closedAt: latest?.closedAt ?? null, reopenReason: latest?.reopenedAt ? latest.reopenReason : null, counts: latest && !latest.reopenedAt ? latest.counts : null,
      lastClosed: last ? { date: fromDbDate(last.date), at: last.closedAt } : null, cash: await this.cashOf(actor),
      stock: (await this.stock.products()).filter((p) => p.countAtClose).map((p) => ({ productId: p.id, name: p.name, expected: have[p.id] ?? 0, inTransit: sent[p.id] ?? 0 })),
      meter: branch.hasMeter ? await this.reports.meterDay(branch, date) : null,
    };
  }

  /** Store items customers can order in the app, and the orders waiting to be delivered. */
  async shop() {
    const [items, orders] = await Promise.all([this.store.items(), this.store.list('OPEN')]);
    return { items, orders: orders.map((o) => ({ id: o.id, ref: o.ref, item: o.item, pay: o.pay, cash: o.cash, points: o.points, orderedOn: o.orderedOn, customer: o.customer.name, number: o.customer.number, area: o.customer.area })) };
  }
}
