import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Transaction } from '../generated/prisma/client';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, toDbDate } from '../common/dates';
import { lockFor, money } from '../common/lock';
import { AuditService } from '../audit/audit.service';
import { LineInput } from '../ledger/posting.service';
import { LedgerService } from '../ledger/ledger.service';
import { PricingService } from '../setup/pricing.service';
import { BottlesService } from '../bottles/bottles.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { StockService } from '../stock/stock.service';
import { NotifyService } from '../notify/notify.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { MoneyService } from '../money/money.service';
import { noteCodes } from '../setup/products';
import { applyAdjust, resolveBill } from '../branch/open-bill';

type Tx = Transaction & { lines: { debit: number; credit: number; account: { code: string; name: string } }[] };
type Item = { productId: string; qty: number; rate?: number; cost?: number };
export type EditInput = {
  reason?: string; items?: Item[]; empties19?: number; cash?: number; depositPart?: number; customerId?: string | null;
  amount?: number; bill?: number; category?: string; note?: string; reference?: string; tid?: string; qty?: number; name?: string; phone?: string;
  paidFrom?: string; dir?: 'in' | 'out'; lines?: LineInput[];
};

class PreviewDone extends Error { constructor(readonly payload: unknown) { super('preview'); } }

const pk = (n: number) => 'PKR ' + new Intl.NumberFormat('en-US').format(n);

/** Owner corrections of posted Register entries. The TX number, date and original prices stay; everything the entry did is worked out again. */
@Injectable()
export class RegisterEditService {
  constructor(
    private prisma: PrismaService, private ledger: LedgerService, private pricing: PricingService, private bottles: BottlesService,
    private stock: StockService, private audit: AuditService, private notify: NotifyService, private loyalty: LoyaltyService, private money: MoneyService,
  ) {}

  private int(n: unknown, what: string, min = 0) {
    const v = n == null ? 0 : Number(n);
    if (!Number.isInteger(v) || v < min) throw new BadRequestException(`${what} must be a whole number, ${min} or more.`);
    return v;
  }

  private kindOf(t: { type: string; method: string | null; lockRole: string; data: unknown }) {
    const d = t.data as any;
    if (t.type === 'payment' && d?.kind === 'receipt') return 'bank';
    if (t.type === 'expense' && d?.kind === 'expense') return 'bank';
    if (t.type === 'transfer') return 'bank';
    if (t.type === 'payment' && (d?.channel === 'branch' || t.lockRole.startsWith('rep:'))) return 'branchPayment';
    if (['sale', 'payment', 'empties'].includes(t.type)) return 'delivery';
    if (t.type === 'expense') return 'expense';
    return t.type;
  }

  /** Why this posted entry cannot be edited, or null. */
  blockedOf(t: { type: string; status: string; lockRole: string; postingDate: Date; data: unknown }, closed: boolean, moves: { kind: string; status: string }[]) {
    if (t.status !== 'POSTED') return 'This entry is not posted.';
    if (closed) return 'That day is closed, so the entry is locked. Reopen the day first, then edit and close it again.';
    const d = t.data as any;
    if (t.type === 'balMove') return 'Balance moves stay as they were posted.';
    if (t.type === 'storeSale' || d?.order) return 'This entry comes from a store order.';
    if (t.type === 'noqrAllocation' || (t.type === 'noqrSale' && d?.allocatedTo)) return 'This no-QR sale was already allocated to a customer.';
    if (d?.offDayBookingId) return 'This delivery belongs to an off-day booking.';
    if (t.type === 'shortage') return 'This entry was posted by the day close. Reopen the day and close it again to recount.';
    if (moves.some((m) => (m.kind === 'empties' || m.kind === 'return') && m.status !== 'PENDING')) return 'The bottles of this entry were already approved or rejected.';
    const editable = ['sale', 'payment', 'empties', 'counterSale', 'bottleSale', 'handover', 'stockHandover', 'expense', 'transfer', 'rental', 'refund', 'bottlesBack', 'noqrSale', 'adjust', 'journal', 'stockPurchase', 'stockAdjust'];
    if (!editable.includes(t.type)) return 'This entry cannot be edited.';
    return null;
  }

  async blockedMap(txs: { id: string; type: string; status: string; lockRole: string; postingDate: Date; data: unknown }[]) {
    const ids = txs.map((t) => t.id);
    const [closes, moves] = await Promise.all([
      this.prisma.dayClose.findMany({ where: { reopenedAt: null }, select: { role: true, date: true } }),
      ids.length ? this.prisma.bottleMove.findMany({ where: { transactionId: { in: ids } }, select: { transactionId: true, kind: true, status: true } }) : [],
    ]);
    const closed = new Set(closes.map((c) => c.role + '|' + fromDbDate(c.date)));
    const byTx = new Map<string, { kind: string; status: string }[]>();
    for (const m of moves) if (m.transactionId) (byTx.get(m.transactionId) ?? byTx.set(m.transactionId, []).get(m.transactionId)!).push(m);
    return new Map(txs.map((t) => [t.id, this.blockedOf(t, closed.has(t.lockRole + '|' + fromDbDate(t.postingDate)), byTx.get(t.id) ?? [])]));
  }

  private async load(id: string): Promise<Tx> {
    const t = await this.prisma.transaction.findUnique({ where: { id }, include: { lines: { include: { account: { select: { code: true, name: true } } } } } });
    if (!t) throw new NotFoundException('Entry not found.');
    return t as Tx;
  }

  private cashOf(t: Tx) {
    return t.lines.filter((l) => l.account.code.startsWith('cash:')).reduce((s, l) => s + l.debit - l.credit, 0);
  }

  private cashAccount(t: Tx) {
    return t.lines.find((l) => l.account.code.startsWith('cash:'))?.account.code ?? (t.createdById ? 'cash:' + t.createdById : null);
  }

  async form(id: string) {
    const t = await this.load(id), d = t.data as any, date = fromDbDate(t.postingDate)!;
    const closed = !!(await this.prisma.dayClose.findFirst({ where: { role: t.lockRole, date: t.postingDate, reopenedAt: null } }));
    const moves = await this.prisma.bottleMove.findMany({ where: { transactionId: id } });
    const blocked = this.blockedOf(t, closed, moves);
    const kind = this.kindOf(t), shown = await noteCodes(this.prisma);
    const customer = t.customerId ? await this.prisma.customer.findUnique({ where: { id: t.customerId }, select: { id: true, name: true, number: true } }) : null;
    const history = ((d?.history ?? []) as any[]).map((h) => ({ at: h.at, by: h.editedBy ?? h.by, reason: h.reason ?? null, note: shown(h.note, t.type), amount: h.amount })).reverse();
    const products = await this.productsFor(kind, t, date);
    const categories = ['expense', 'bank'].includes(kind) ? await this.money.expenseCategories({ kind: 'staff', id: '', name: '', role: 'OWNER' }) : [];
    const accounts = kind === 'journal' ? await this.prisma.account.findMany({ where: { active: true }, select: { code: true, name: true }, orderBy: { code: 'asc' } }) : [];
    const handover = ['handover', 'stockHandover'].includes(t.type) ? await this.prisma.handover.findFirst({ where: { transactionId: id } }) : null;
    const stockMoves = ['stockAdjust', 'stockPurchase', 'stockHandover', 'bottleSale'].includes(t.type) ? await this.prisma.stockMove.findMany({ where: { transactionId: id } }) : [];
    return {
      id: t.id, ref: t.ref, type: t.type, kind, date, createdAt: t.createdAt, by: t.createdBy, note: shown(t.note, t.type), blocked, customer,
      cash: Math.abs(this.cashOf(t)) || (d?.cash ?? t.amount ?? 0), amount: t.amount, bill: d?.bill ?? t.amount ?? 0, depositPart: d?.split?.deposit ?? 0,
      items: (d?.items ?? []).filter((i: Item) => i.productId !== 'OFF'), empties19: d?.empties19 ?? 0,
      category: d?.category ?? null, reference: d?.reference ?? null, tid: d?.tid ?? handover?.tid ?? null, paidFrom: t.method === 'jazz' || t.method === 'bank' ? t.method : 'cash',
      dir: d?.dir ?? null, holder: d?.holder ?? null, name: d?.noqr?.name ?? null, phone: d?.noqr?.phone ?? null, walkIn: !!d?.walkIn,
      qty: d?.qty ?? null, products, categories, accounts, history,
      lines: t.lines.map((l) => ({ account: l.account.code, name: l.account.name, debit: l.debit, credit: l.credit })),
      handover: handover ? { amount: handover.amount, tid: handover.tid, items: handover.items, kind: handover.kind } : null,
      stockQty: stockMoves[0]?.qty ?? null, stockProduct: stockMoves[0]?.productId ?? null,
    };
  }

  private async productsFor(kind: string, t: Tx, date: string) {
    const d = t.data as any, stored = (d?.items ?? []) as Item[];
    if (kind === 'delivery' || kind === 'noqrSale') {
      const prices = t.customerId ? await this.pricing.customerPrices(t.customerId, date) : {};
      const rows = await this.prisma.product.findMany({ where: { kind: { in: ['BOTTLE', 'OPEN_WATER'] } }, orderBy: { sortOrder: 'asc' } });
      return rows.filter((p) => p.active || stored.some((i) => i.productId === p.id)).map((p) => ({ productId: p.id, name: p.name, rate: stored.find((i) => i.productId === p.id)?.rate ?? prices[p.id] ?? null })).filter((p) => p.rate != null || kind === 'noqrSale');
    }
    if (kind === 'counterSale' || kind === 'bottleSale') {
      const branchId = t.branchId!;
      const goods = await this.pricing.goodsPrices(branchId, t.customerId, date);
      const rates = { ...(await this.pricing.counterPrices(branchId, t.customerId, date)), ...goods };
      const kinds = kind === 'bottleSale' ? ['GOODS'] : ['BOTTLE', 'OPEN_WATER'];
      const rows = await this.prisma.product.findMany({ where: { kind: { in: kinds as any } }, orderBy: { sortOrder: 'asc' } });
      return rows.filter((p) => p.active || stored.some((i) => i.productId === p.id)).map((p) => ({ productId: p.id, name: p.name, rate: stored.find((i) => i.productId === p.id)?.rate ?? rates[p.id] ?? null, stock: p.kind === 'GOODS' && p.trackStock })).filter((p) => p.rate != null);
    }
    if (kind === 'stockHandover' || kind === 'stockPurchase' || kind === 'stockAdjust') {
      const rows = await this.stock.products();
      return rows.map((p) => ({ productId: p.id, name: p.name, rate: stored.find((i) => i.productId === p.id)?.cost ?? null }));
    }
    return [];
  }

  async preview(actor: Actor, id: string, input: EditInput) {
    try {
      await this.prisma.$transaction(async (db) => { throw new PreviewDone(await this.apply(db, actor, id, input, false)); }, { timeout: 20000 });
    } catch (e) {
      if (e instanceof PreviewDone) return e.payload;
      throw e;
    }
  }

  async save(actor: Actor, id: string, input: EditInput) {
    const why = String(input.reason ?? '').trim();
    if (why.length < 5) throw new BadRequestException('Write the reason for the change (a few words).');
    return this.prisma.$transaction((db) => this.apply(db, actor, id, { ...input, reason: why }, true), { timeout: 20000 });
  }

  private async apply(db: Db, actor: Actor, id: string, input: EditInput, save: boolean) {
    await lockFor(db, 'entry:' + id);
    const t = await db.transaction.findUniqueOrThrow({ where: { id }, include: { lines: { include: { account: { select: { code: true, name: true } } } } } }) as Tx;
    const closed = !!(await db.dayClose.findFirst({ where: { role: t.lockRole, date: t.postingDate, reopenedAt: null } }));
    const moves = await db.bottleMove.findMany({ where: { transactionId: id } });
    const blocked = this.blockedOf(t, closed, moves);
    if (blocked) throw new BadRequestException(blocked);
    const before = await this.snapshot(db, t);
    const cashBefore = await this.cashFree(db, before.cashCodes);

    const d = t.data as any, date = fromDbDate(t.postingDate)!, kind = this.kindOf(t);
    const customers = [t.customerId, input.customerId].filter(Boolean) as string[];
    const holders = [...new Set((await db.stockMove.findMany({ where: { transactionId: id } })).map((m) => m.holder))];
    await lockFor(db, ...before.cashCodes, ...customers.map((c) => 'customer:' + c), ...holders.map((h) => 'stock:' + h));

    const stockWas = await db.stockMove.findMany({ where: { transactionId: id } });
    await db.transactionLine.deleteMany({ where: { transactionId: id } });
    await db.stockMove.deleteMany({ where: { transactionId: id } });
    await db.pointsEntry.deleteMany({ where: { txId: id, kind: { in: ['earn', 'signup'] } } });
    await db.bottleMove.deleteMany({ where: { transactionId: id } });

    const next = await this.rebuild(db, t, kind, date, input, stockWas);
    const { history = [], ...was } = d ?? {};
    const version = { at: new Date().toISOString(), by: t.createdBy, editedBy: actor.name, reason: input.reason ?? null, customerId: t.customerId, amount: t.amount, note: t.note, data: was };
    if (next.lines.length) {
      const accounts = await db.account.findMany({ where: { code: { in: next.lines.map((l) => l.account) } } });
      const missing = next.lines.find((l) => !accounts.find((a) => a.code === l.account));
      if (missing) throw new BadRequestException('Unknown account ' + missing.account + '.');
      await db.transactionLine.createMany({ data: next.lines.map((l) => ({ transactionId: id, accountId: accounts.find((a) => a.code === l.account)!.id, debit: l.debit ?? 0, credit: l.credit ?? 0, postingDate: t.postingDate })) });
    }
    await db.transaction.update({ where: { id }, data: {
      type: next.type ?? t.type, customerId: next.customerId === undefined ? t.customerId : next.customerId, amount: next.amount, method: next.method === undefined ? t.method : next.method,
      note: next.note, data: { ...next.data, history: save ? [...history, version] : history } as Prisma.InputJsonValue,
    } });

    const afterTx = await db.transaction.findUniqueOrThrow({ where: { id }, include: { lines: { include: { account: { select: { code: true, name: true } } } } } }) as Tx;
    await this.guard(db, before, afterTx, cashBefore);
    const after = await this.snapshot(db, afterTx);
    const result = { ref: t.ref, id: t.id, before, after, note: next.note, amount: next.amount };
    if (!save) return result;

    if (t.customerId && t.customerId !== afterTx.customerId) await this.notify.notify(t.customerId, 'adjust', `Correction: ${t.ref} was not yours and was removed from your account.`, db);
    if (afterTx.customerId) await this.notify.notify(afterTx.customerId, 'adjust', `Correction to ${t.ref}: ${(await noteCodes(db))(next.note, afterTx.type)}`, db);
    await this.audit.log(actor, 'Register entry edited', `${t.ref} · ${next.note}`, input.reason!.trim(), { before: version, after: { customerId: afterTx.customerId, amount: next.amount, note: next.note } }, db);
    return { ref: t.ref, id: t.id };
  }

  private async rebuild(db: Db, t: Tx, kind: string, date: string, input: EditInput, stockWas: { holder: string; productId: string; qty: number }[]): Promise<{ type?: string; customerId?: string | null; amount: number | null; method?: string | null; note: string; data: object; lines: LineInput[] }> {
    if (kind === 'delivery') return this.delivery(db, t, date, input);
    if (kind === 'branchPayment') return this.branchPayment(db, t, input);
    if (kind === 'counterSale' || kind === 'bottleSale') return this.counter(db, t, date, input);
    if (kind === 'expense') return this.cashExpense(db, t, input);
    if (kind === 'bank') return this.bank(db, t, input);
    if (kind === 'handover') return this.cashHandover(db, t, input);
    if (kind === 'stockHandover') return this.stockHandover(db, t, date, input);
    if (kind === 'rental') return this.rental(db, t, date, input);
    if (kind === 'refund') return this.refund(db, t, input);
    if (kind === 'bottlesBack') return this.bottlesBack(db, t, date, input);
    if (kind === 'noqrSale') return this.noqr(db, t, input);
    if (kind === 'adjust') return this.adjust(db, t, input);
    if (kind === 'journal') return this.journal(t, input);
    if (kind === 'stockPurchase') return this.purchase(db, t, date, input, stockWas);
    if (kind === 'stockAdjust') return this.stockAdjust(db, t, date, input, stockWas);
    throw new BadRequestException('This entry cannot be edited.');
  }

  private async delivery(db: Db, t: Tx, date: string, input: EditInput) {
    const d = t.data as any, cId = t.customerId!;
    const items = (input.items ?? d.items ?? []).filter((i: Item) => this.int(i.qty, 'Quantity') > 0 && i.productId !== 'OFF');
    const empties = this.int(input.empties19 ?? d.empties19, 'Empties'), cash = this.int(input.cash ?? Math.abs(this.cashOf(t)), 'Cash');
    if (!items.length && !empties && !cash) throw new BadRequestException('Enter the bottles given, the empties back or the cash received.');
    const stored = Object.fromEntries(((d.items ?? []) as Item[]).map((i) => [i.productId, i.rate]));
    const prices = { ...(await this.pricing.customerPrices(cId, date, db)), ...stored };
    const billed: { productId: string; qty: number; rate: number }[] = items.map((i: Item) => {
      if (prices[i.productId] == null) throw new BadRequestException('No price set for ' + i.productId + '.');
      return { productId: i.productId, qty: i.qty, rate: prices[i.productId]! };
    });
    const products = await db.product.findMany({ where: { id: { in: billed.map((b) => b.productId) } } });
    if (products.some((p) => p.kind === 'GOODS')) throw new BadRequestException('Bottles and caps are sold at the branch counter.');
    const lines: LineInput[] = [], revenue: Record<string, number> = {};
    let bill = 0;
    for (const b of billed) {
      const amt = b.qty * b.rate; bill += amt;
      if (!amt) continue;
      const acc = products.find((p) => p.id === b.productId)?.revenueAccountCode || 'rev:bottles';
      revenue[acc] = (revenue[acc] || 0) + amt;
    }
    if (bill > 0) { lines.push({ account: 'ar:' + cId, debit: bill }); for (const [acc, amt] of Object.entries(revenue)) lines.push({ account: acc, credit: amt }); }
    const filled19 = billed.filter((b) => b.productId === 'R19').reduce((s, b) => s + b.qty, 0);
    const net = filled19 - Math.min(empties, filled19), extra = Math.max(0, empties - filled19);
    const waterBefore = await this.ledger.balance('ar:' + cId, undefined, db), depositBefore = await this.bottles.summary(cId, db);
    let split = DeliveriesService.split(cash, waterBefore + bill, depositBefore.due + net * (prices.DEP ?? 0));
    if (input.depositPart != null) {
      const depositPart = this.int(input.depositPart, 'The deposit part');
      if (depositPart > cash) throw new BadRequestException('The deposit part cannot be more than the cash received.');
      const water = Math.min(cash - depositPart, Math.max(0, waterBefore + bill));
      split = { water, deposit: depositPart, advance: cash - depositPart - water };
    }
    const cashAcc = this.cashAccount(t) ?? 'cash:' + t.createdById;
    if (cash > 0) {
      lines.push({ account: cashAcc, debit: cash });
      if (split.water + split.advance > 0) lines.push({ account: 'ar:' + cId, credit: split.water + split.advance });
      if (split.deposit > 0) lines.push({ account: 'dep:' + cId, credit: split.deposit });
    }
    const holder = t.createdById!;
    if (net !== 0) await db.bottleMove.create({ data: { customerId: cId, transactionId: t.id, postingDate: t.postingDate, kind: 'delivery', qty: net, createdById: holder } });
    if (extra > 0) await db.bottleMove.create({ data: { customerId: cId, transactionId: t.id, postingDate: t.postingDate, kind: 'empties', qty: -extra, status: 'PENDING', createdById: holder, note: `${extra} more empties back than filled given` } });
    if (billed.length) await this.loyalty.earn(db, cId, billed, date, t.id);
    const note = [billed.map((b) => `${b.qty} × ${b.productId}`).join(', '), empties ? `${empties} × 19L empties back` : '', cash ? `cash PKR ${cash}` : ''].filter(Boolean).join(' · ') || 'Entry cancelled by a correction';
    return { type: items.length ? 'sale' : cash && !empties ? 'payment' : 'empties', customerId: cId, amount: cash || bill || null, method: cash ? 'cash' : null, note, data: { ...d, items: billed, empties19: empties, split, bill, netBottles: net, extraEmpties: extra }, lines };
  }

  private async branchPayment(db: Db, t: Tx, input: EditInput) {
    const customerId = input.customerId === undefined ? t.customerId : input.customerId;
    if (!customerId) throw new BadRequestException('Pick the customer.');
    const amount = this.int(input.amount ?? input.cash ?? t.amount, 'The cash received', 1);
    const c = await db.customer.findUnique({ where: { id: customerId } });
    if (!c || c.status === 'REJECTED' || c.status === 'PENDING') throw new BadRequestException('Customer not found.');
    const owed = await this.ledger.balance('ar:' + c.id, undefined, db), { due } = await this.bottles.summary(c.id, db);
    const split = DeliveriesService.split(amount, owed, due);
    const cashAcc = this.cashAccount(t)!;
    const lines: LineInput[] = [{ account: cashAcc, debit: amount }, ...(split.water + split.advance ? [{ account: 'ar:' + c.id, credit: split.water + split.advance }] : []), ...(split.deposit ? [{ account: 'dep:' + c.id, credit: split.deposit }] : [])];
    return { customerId: c.id, amount, method: 'cash', note: 'Cash at the branch', data: { split, channel: 'branch' }, lines };
  }

  private async counter(db: Db, t: Tx, date: string, input: EditInput) {
    const d = t.data as any, branchId = t.branchId!;
    const qty = new Map<string, number>();
    for (const i of input.items ?? d.items ?? []) {
      if (!Number.isInteger(i.qty) || i.qty < 0) throw new BadRequestException('Use whole numbers.');
      if (i.qty) qty.set(i.productId, (qty.get(i.productId) ?? 0) + i.qty);
    }
    if (!qty.size) throw new BadRequestException('Enter what was filled or sold.');
    const products = await db.product.findMany({ where: { id: { in: [...qty.keys()] } } });
    const goods = products.filter((p) => p.kind === 'GOODS'), water = products.filter((p) => p.kind === 'BOTTLE' || p.kind === 'OPEN_WATER');
    if (goods.length && water.length) throw new BadRequestException('Record the refill and the bottles sold as two entries.');
    const type = goods.length ? 'bottleSale' : 'counterSale';
    if (type !== t.type) throw new BadRequestException('Record the refill and the bottles sold as two entries.');
    const customerId = input.customerId === undefined ? t.customerId : input.customerId;
    const c = customerId ? await db.customer.findUnique({ where: { id: customerId } }) : null;
    if (customerId && (!c || c.status === 'PENDING' || c.status === 'REJECTED')) throw new BadRequestException('Customer not found.');
    const stored = Object.fromEntries(((d.items ?? []) as Item[]).map((i) => [i.productId, i.rate]));
    const live = { ...(await this.pricing.counterPrices(branchId, c?.id ?? null, date, db)), ...(await this.pricing.goodsPrices(branchId, c?.id ?? null, date, db)) };
    const items = [...qty].map(([productId, q]) => ({ productId, qty: q, rate: stored[productId] ?? live[productId], product: products.find((p) => p.id === productId)! }));
    let listBill = 0; const revenue: Record<string, number> = {};
    for (const i of items) {
      if (i.rate == null) throw new BadRequestException(`No counter price for ${i.product.name}.`);
      const amt = i.qty * i.rate, acc = i.product.revenueAccountCode || 'rev:bottles';
      listBill += amt; if (amt) revenue[acc] = (revenue[acc] ?? 0) + amt;
    }
    const openQty = qty.get('OPEN') ?? 0;
    const bill = resolveBill(listBill, openQty, input.bill, d.bill);
    applyAdjust(revenue, bill - listBill, items.find((i) => i.productId === 'OPEN')?.product.revenueAccountCode || 'rev:open');
    if (!bill) throw new BadRequestException('There is nothing to charge.');
    const cash = c ? this.int(input.cash ?? d.cash ?? 0, 'Cash') : bill;
    if (!c && input.cash != null && this.int(input.cash, 'Cash') !== bill) throw new BadRequestException(`Walk-in customers pay exactly PKR ${bill}.`);
    const credits: LineInput[] = Object.entries(revenue).map(([account, credit]) => ({ account, credit }));
    const cashAcc = this.cashAccount(t) ?? 'cash:' + t.createdById;
    let lines: LineInput[], split = null as ReturnType<typeof DeliveriesService.split> | null;
    if (!c) lines = [{ account: cashAcc, debit: bill }, ...credits];
    else {
      const owed = await this.ledger.balance('ar:' + c.id, undefined, db);
      lines = [{ account: 'ar:' + c.id, debit: bill }, ...credits];
      if (cash) { split = DeliveriesService.split(cash, owed + bill, (await this.bottles.summary(c.id, db)).due); lines.push({ account: cashAcc, debit: cash }, ...(split.water + split.advance ? [{ account: 'ar:' + c.id, credit: split.water + split.advance }] : []), ...(split.deposit ? [{ account: 'dep:' + c.id, credit: split.deposit }] : [])); }
    }
    const tracked = items.filter((i) => i.product.trackStock && i.product.kind === 'GOODS').map((i) => ({ productId: i.productId, qty: i.qty, name: i.product.name }));
    if (tracked.length) { await lockFor(db, 'stock:' + branchId); await this.stock.requireFree(branchId, tracked, db); await this.stock.move(db, t.id, date, branchId, tracked, -1); }
    if (c) await this.loyalty.earn(db, c.id, items, date, t.id);
    const billed = items.map(({ productId, qty: q, rate }) => ({ productId, qty: q, rate }));
    const note = type === 'counterSale' ? billed.map((b) => `${b.qty} × ${b.productId}`).join(', ') : items.map((i) => `${i.qty} × ${i.product.name}`).join(', ');
    return { type, customerId: c?.id ?? null, amount: cash || bill, method: cash ? 'cash' : null, note, data: { items: billed, bill, listBill, adjust: bill - listBill, cash: c ? cash : bill, split, walkIn: !c }, lines };
  }

  private async cashExpense(db: Db, t: Tx, input: EditInput) {
    const d = t.data as any, amount = this.int(input.amount ?? t.amount, 'The amount', 1);
    const category = input.category ?? d.category, note = String(input.note ?? t.note ?? '').trim();
    if (!category?.startsWith('exp:')) throw new BadRequestException('Pick the expense category.');
    const acc = await db.account.findUnique({ where: { code: category } });
    if (!acc?.active) throw new BadRequestException('Pick the expense category.');
    if (note.length < 3) throw new BadRequestException('Write what it was for.');
    const cashAcc = this.cashAccount(t)!;
    return { customerId: null, amount, method: 'cash', note, data: { category }, lines: [{ account: category, debit: amount }, { account: cashAcc, credit: amount }] };
  }

  private async bank(db: Db, t: Tx, input: EditInput) {
    const d = t.data as any, amount = this.int(input.amount ?? t.amount, 'The amount', 1);
    const account = d.account as 'jazz' | 'bank', kind = d.kind as string;
    const reference = input.reference === undefined ? d.reference : input.reference;
    const note = input.note === undefined ? (t.note?.replace(/ · Ref .+$/, '') ?? '') : input.note;
    const lines: LineInput[] = [];
    let split = null as any, customerId: string | null = t.customerId;
    if (kind === 'receipt') {
      lines.push({ account, debit: amount });
      customerId = input.customerId === undefined ? t.customerId : input.customerId;
      if (customerId) {
        const c = await db.customer.findUnique({ where: { id: customerId } });
        if (!c) throw new BadRequestException('Customer not found.');
        split = DeliveriesService.split(amount, await this.ledger.balance('ar:' + c.id, undefined, db), (await this.bottles.summary(c.id, db)).due);
        if (split.water + split.advance) lines.push({ account: 'ar:' + c.id, credit: split.water + split.advance });
        if (split.deposit) lines.push({ account: 'dep:' + c.id, credit: split.deposit });
      } else lines.push({ account: 'rev:other', credit: amount });
    } else if (kind === 'expense') {
      const category = input.category ?? d.category;
      if (!category?.startsWith('exp:')) throw new BadRequestException('Pick the expense category.');
      lines.push({ account: category, debit: amount }, { account, credit: amount });
    } else if (kind === 'toOwner') {
      const owner = await db.user.findFirst({ where: { role: 'OWNER', active: true } });
      if (!owner) throw new BadRequestException('No owner account.');
      lines.push({ account: 'cash:' + owner.id, debit: amount }, { account, credit: amount });
    } else throw new BadRequestException('This entry cannot be edited.');
    const text = [String(note || '').trim(), reference ? 'Ref ' + reference : ''].filter(Boolean).join(' · ') || null;
    return { customerId, amount, method: account, note: text ?? t.note ?? '', data: { ...d, category: input.category ?? d.category ?? null, reference: reference ?? null, split }, lines };
  }

  private async cashHandover(db: Db, t: Tx, input: EditInput) {
    const h = await db.handover.findFirst({ where: { transactionId: t.id } });
    if (!h) throw new BadRequestException('The handover of this entry was not found.');
    const amount = this.int(input.amount ?? h.amount, 'The amount', 1);
    const tid = input.tid === undefined ? h.tid : (String(input.tid || '').trim() || null);
    await db.handover.update({ where: { id: h.id }, data: { amount, tid } });
    const to = h.toAccount ?? 'cash:' + h.toUserId;
    return { amount, note: t.note ?? h.ref + ' accepted', data: { ...(t.data as any), tid: tid ?? undefined, handover: h.ref }, lines: [{ account: to, debit: amount }, { account: 'cash:' + h.fromUserId, credit: amount }] };
  }

  private async stockHandover(db: Db, t: Tx, date: string, input: EditInput) {
    const h = await db.handover.findFirst({ where: { transactionId: t.id } });
    if (!h) throw new BadRequestException('The handover of this entry was not found.');
    const items = await this.stock.checkItems(input.items ?? (h.items as any) ?? [], db);
    await lockFor(db, 'stock:' + h.fromHolder, 'stock:' + h.toHolder);
    await this.stock.requireFree(h.fromHolder!, items, db);
    await db.handover.update({ where: { id: h.id }, data: { items: items.map(({ productId, qty }) => ({ productId, qty })) } });
    await this.stock.move(db, t.id, date, h.fromHolder!, items, -1);
    await this.stock.move(db, t.id, date, h.toHolder!, items, 1);
    return { amount: 0, note: `${h.ref} · ${this.stock.text(items)}`, data: { handover: h.ref, from: h.fromHolder, to: h.toHolder }, lines: [] };
  }

  private async rental(db: Db, t: Tx, date: string, input: EditInput) {
    const d = t.data as any, qty = this.int(input.qty ?? d.qty, 'The number of bottles', 1);
    const rate = d.rate ?? 0, cash = this.int(input.cash ?? input.amount ?? t.amount ?? 0, 'The deposit received');
    const cId = t.customerId!;
    await db.bottleMove.create({ data: { customerId: cId, transactionId: t.id, postingDate: t.postingDate, kind: 'rental', qty, createdById: t.createdById } });
    const cashAcc = this.cashAccount(t) ?? 'cash:' + t.createdById;
    return { amount: cash, method: 'cash', note: `${qty} × 19L rented out`, data: { qty, rate }, lines: cash > 0 ? [{ account: cashAcc, debit: cash }, { account: 'dep:' + cId, credit: cash }] : [] };
  }

  private async refund(db: Db, t: Tx, input: EditInput) {
    const amount = this.int(input.amount ?? t.amount, 'The cash given', 1), cId = t.customerId!;
    const water = await this.ledger.balance('ar:' + cId, undefined, db), due = (await this.bottles.summary(cId, db)).due;
    const refundable = Math.max(0, -due), advance = Math.max(0, -water), available = refundable + advance;
    if (amount > available) throw new BadRequestException(available ? `Only ${money(available)} can be given. This customer's wallet cannot go below PKR 0.` : 'This customer has no wallet balance to give back.');
    const deposit = Math.min(amount, refundable), fromAdvance = amount - deposit, cashAcc = this.cashAccount(t)!;
    const waterAfter = water + fromAdvance, depositAfter = due + deposit;
    return { amount, method: 'cash', note: t.note ?? 'Cash given at the branch', data: { split: { deposit, advance: fromAdvance }, walletAfter: Math.max(0, -waterAfter) + Math.max(0, -depositAfter) },
      lines: [...(deposit ? [{ account: 'dep:' + cId, debit: deposit }] : []), ...(fromAdvance ? [{ account: 'ar:' + cId, debit: fromAdvance }] : []), { account: cashAcc, credit: amount }] };
  }

  private async bottlesBack(db: Db, t: Tx, date: string, input: EditInput) {
    const qty = this.int(input.qty ?? (t.data as any).qty, 'The number of bottles', 1), cId = t.customerId!;
    const waiting = -((await db.bottleMove.aggregate({ where: { customerId: cId, status: 'PENDING', kind: 'return' }, _sum: { qty: true } }))._sum.qty ?? 0);
    const has = Math.max(0, (await this.bottles.summary(cId, db)).bottles - waiting);
    if (qty > has) throw new BadRequestException(`This customer has only ${has} × 19L bottles.`);
    await db.bottleMove.create({ data: { customerId: cId, transactionId: t.id, postingDate: t.postingDate, kind: 'return', qty: -qty, status: 'PENDING', createdById: t.createdById, note: 'Rented bottles returned at the branch' } });
    return { amount: null, note: `${qty} × 19L received back at the branch`, data: { qty }, lines: [] };
  }

  private async noqr(db: Db, t: Tx, input: EditInput) {
    const d = t.data as any;
    const items: { productId: string; qty: number }[] = (input.items ?? d.items ?? []).filter((i: Item) => this.int(i.qty, 'Quantity') > 0).map((i: Item) => ({ productId: i.productId, qty: i.qty }));
    const empties = this.int(input.empties19 ?? d.empties19, 'Empties'), cash = this.int(input.cash ?? t.amount ?? 0, 'Cash');
    if (!items.length && !cash) throw new BadRequestException('Enter the bottles delivered or the cash received.');
    const noqr = { name: (input.name === undefined ? d.noqr?.name : input.name)?.trim() || null, phone: (input.phone === undefined ? d.noqr?.phone : input.phone)?.trim() || null };
    const note = 'No QR · ' + [items.map((i) => `${i.qty} × ${i.productId}`).join(', '), cash ? `cash PKR ${cash}` : ''].filter(Boolean).join(' · ');
    const cashAcc = this.cashAccount(t) ?? 'cash:' + t.createdById;
    return { amount: cash || null, method: cash ? 'cash' : null, note, data: { ...d, items, empties19: empties, noqr, allocatedTo: null }, lines: cash > 0 ? [{ account: cashAcc, debit: cash }, { account: 'noqr', credit: cash }] : [] };
  }

  private async adjust(db: Db, t: Tx, input: EditInput) {
    const d = t.data as any, amount = this.int(input.amount ?? t.amount, 'The amount', 1);
    const dir = input.dir ?? d.dir, holder = d.holder, note = String(input.note ?? t.note ?? '').trim();
    if (!['in', 'out'].includes(dir)) throw new BadRequestException('Pick money in or out.');
    if (note.length < 5) throw new BadRequestException('Write the reason (a few words).');
    const [debit, credit] = dir === 'in' ? [holder, 'exp:shortage'] : ['exp:shortage', holder];
    return { amount, note, data: { holder, dir }, lines: [{ account: debit, debit: amount }, { account: credit, credit: amount }] };
  }

  private journal(t: Tx, input: EditInput) {
    const lines = (input.lines ?? t.lines.map((l) => ({ account: l.account.code, debit: l.debit || undefined, credit: l.credit || undefined }))).filter((l) => (l.debit ?? 0) + (l.credit ?? 0) > 0);
    if (lines.length < 2) throw new BadRequestException('A journal entry needs at least two lines.');
    let dr = 0, cr = 0;
    for (const l of lines) {
      const debit = l.debit ?? 0, credit = l.credit ?? 0;
      if (!Number.isInteger(debit) || !Number.isInteger(credit) || debit < 0 || credit < 0 || (debit > 0) === (credit > 0)) throw new BadRequestException('Each line is either a debit or a credit, in whole rupees.');
      dr += debit; cr += credit;
    }
    if (dr !== cr) throw new BadRequestException(`Debits (${dr}) must equal credits (${cr}).`);
    const note = String(input.note ?? t.note ?? '').trim();
    if (note.length < 5) throw new BadRequestException('Write the reason (a few words).');
    return { amount: dr, note, data: t.data as object, lines };
  }

  private async purchase(db: Db, t: Tx, date: string, input: EditInput, stockWas: { holder: string }[]) {
    const d = t.data as any, raw = (input.items ?? d.items ?? []) as Item[];
    const items = await this.stock.checkItems(raw, db);
    if (raw.some((i) => i.qty && (!Number.isInteger(i.cost) || (i.cost ?? 0) < 0))) throw new BadRequestException('Enter the cost of each piece in whole rupees (0 if you already own it).');
    const costOf = (id: string) => raw.find((i) => i.productId === id)?.cost ?? (d.items ?? []).find((i: Item) => i.productId === id)?.cost ?? 0;
    const bought = items.map((i) => ({ productId: i.productId, qty: i.qty, cost: costOf(i.productId) }));
    const total = bought.reduce((s, i) => s + i.qty * i.cost, 0);
    const paidFrom = input.paidFrom === 'jazz' || input.paidFrom === 'bank' ? input.paidFrom : (t.method === 'jazz' || t.method === 'bank' ? t.method : this.cashAccount(t) ?? 'cash:' + t.createdById);
    const holder = stockWas[0]?.holder ?? t.branchId;
    if (!holder) throw new BadRequestException('The stock place of this purchase was not found.');
    await this.stock.move(db, t.id, date, holder, items, 1);
    const extra = input.note?.trim();
    const note = `${this.stock.text(items)} bought${extra ? ' · ' + extra : ''}`;
    return { amount: total, method: total ? (String(paidFrom).startsWith('cash') ? 'cash' : paidFrom) : null, note, data: { items: bought }, lines: total ? [{ account: 'exp:stock', debit: total }, { account: paidFrom, credit: total }] : [] };
  }

  private async stockAdjust(db: Db, t: Tx, date: string, input: EditInput, stockWas: { holder: string; productId: string; qty: number }[]) {
    const d = t.data as any, holder = d.holder as string;
    const productId = input.items?.[0]?.productId ?? stockWas[0]?.productId;
    const signed = input.qty ?? (stockWas[0]?.qty ?? 0);
    if (!productId || !Number.isInteger(signed) || !signed) throw new BadRequestException('Enter how many to add or remove.');
    const [item] = await this.stock.checkItems([{ productId, qty: Math.abs(signed) }], db);
    const why = String(input.note ?? t.note?.split(' · ').slice(1).join(' · ') ?? '').trim();
    if (why.length < 5) throw new BadRequestException('Write the reason (a few words).');
    await lockFor(db, 'stock:' + holder);
    if (signed < 0) await this.stock.requireFree(holder, [item], db);
    await this.stock.move(db, t.id, date, holder, [item], signed > 0 ? 1 : -1);
    return { amount: null, note: `${signed > 0 ? '+' : '−'}${item.qty} × ${item.name} · ${why}`, data: { holder }, lines: [] };
  }

  private async snapshot(db: Db, t: Tx) {
    const lines = t.lines.map((l) => ({ account: l.account.code, name: l.account.name, debit: l.debit, credit: l.credit }));
    const cashCodes = [...new Set(t.lines.map((l) => l.account.code).filter((c) => c.startsWith('cash:') || c === 'jazz' || c === 'bank'))];
    const customer = t.customerId ? { id: t.customerId, water: await this.ledger.balance('ar:' + t.customerId, undefined, db), ...(await this.bottles.summary(t.customerId, db)) } : null;
    const stockMoves = await db.stockMove.findMany({ where: { transactionId: t.id } });
    const stock = [];
    for (const holder of [...new Set(stockMoves.map((m) => m.holder))]) stock.push({ holder, onHand: await this.stock.onHand(holder, db) });
    const cash = [];
    for (const code of cashCodes) cash.push({ code, balance: await this.ledger.balance(code, undefined, db) });
    return { amount: t.amount, note: t.note, customerId: t.customerId, lines, customer, stock, cash, cashCodes };
  }

  private async cashFree(db: Db, codes: string[]) {
    const out: Record<string, number> = {};
    for (const code of codes) {
      const bal = await this.ledger.balance(code, undefined, db);
      if (code.startsWith('cash:')) {
        const userId = code.slice(5);
        const sent = (await db.handover.aggregate({ where: { fromUserId: userId, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0;
        out[code] = bal - sent;
      } else out[code] = bal;
    }
    return out;
  }

  private async guard(db: Db, before: Awaited<ReturnType<RegisterEditService['snapshot']>>, after: Tx, cashBefore: Record<string, number>) {
    const codes = [...new Set([...before.cashCodes, ...after.lines.map((l) => l.account.code).filter((c) => c.startsWith('cash:') || c === 'jazz' || c === 'bank')])];
    const cashAfter = await this.cashFree(db, codes);
    for (const code of codes) {
      const now = cashAfter[code] ?? 0, was = cashBefore[code] ?? now;
      if (now < 0 && now < was) {
        const name = code.startsWith('cash:') ? ((await db.user.findUnique({ where: { id: code.slice(5) } }))?.name ?? code) : code === 'jazz' ? 'JazzCash' : 'Bank';
        throw new BadRequestException(`${name} has already handed that cash over: this change leaves them ${pk(-now)} short.`);
      }
    }
    const holders = [...new Set([...(await db.stockMove.findMany({ where: { transactionId: after.id } })).map((m) => m.holder), ...before.stock.map((s) => s.holder)])];
    for (const holder of holders) {
      const have = await this.stock.onHand(holder, db);
      const short = Object.entries(have).find(([, q]) => q < 0);
      if (short) throw new BadRequestException(`This change would leave ${holder} with ${short[1]} × ${short[0]} in stock.`);
    }
    const customers = [...new Set([before.customerId, after.customerId].filter(Boolean) as string[])];
    for (const id of customers) {
      const s = await this.bottles.summary(id, db);
      if (s.bottles < 0) throw new BadRequestException('This change would leave the customer with fewer than 0 bottles.');
    }
  }
}
