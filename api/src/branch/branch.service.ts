import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PostingService, LineInput } from '../ledger/posting.service';
import { PricingService } from '../setup/pricing.service';
import { BottlesService } from '../bottles/bottles.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { NotifyService } from '../notify/notify.service';
import { LoyaltyService } from '../loyalty/loyalty.service';

/**
 * Branch counter (branch rep): refills at the branch's counter prices (the customer fills his own bottle, so no bottle moves),
 * renting out 19L bottles with deposit, and rented bottles returned (waits for owner/admin approval).
 */
@Injectable()
export class BranchService {
  constructor(private prisma: PrismaService, private posting: PostingService, private pricing: PricingService, private bottles: BottlesService, private audit: AuditService, private notify: NotifyService, private loyalty: LoyaltyService) {}

  private branchOf(actor: Actor) {
    if (!actor.branchId) throw new ForbiddenException('You are not assigned to a branch.');
    return actor.branchId;
  }

  async counterSale(actor: Actor, d: { customerId?: string; items: { productId: string; qty: number }[]; cash: number; clientId?: string }) {
    const branchId = this.branchOf(actor);
    const items = (d.items || []).filter((i) => i.qty > 0);
    if (!items.length) throw new BadRequestException('Enter what was filled.');
    if (items.some((i) => !Number.isInteger(i.qty)) || !Number.isInteger(d.cash) || d.cash < 0) throw new BadRequestException('Use whole numbers.');
    const date = todayPk();
    const prices = await this.pricing.branchPrices(branchId, date);
    const products = await this.prisma.product.findMany({ where: { id: { in: items.map((i) => i.productId) } } });
    let bill = 0; const revenue: Record<string, number> = {};
    const billed = items.map((i) => {
      if (prices[i.productId] == null) throw new BadRequestException('No counter price for ' + i.productId + '.');
      const amt = i.qty * prices[i.productId]; bill += amt;
      const acc = products.find((p) => p.id === i.productId)?.revenueAccountCode || 'rev:bottles';
      revenue[acc] = (revenue[acc] || 0) + amt;
      return { productId: i.productId, qty: i.qty, rate: prices[i.productId] };
    });
    const lines: LineInput[] = [];
    let split = null as any;
    if (!d.customerId) {
      if (d.cash !== bill) throw new BadRequestException(`Walk-in customer: take the full PKR ${bill}.`);
      lines.push({ account: 'cash:' + actor.id, debit: bill }, ...Object.entries(revenue).map(([a, v]) => ({ account: a, credit: v })));
    } else {
      const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
      if (!c || c.status !== 'ACTIVE') throw new BadRequestException('Pick an active customer (or sell to a walk-in).');
      lines.push({ account: 'ar:' + c.id, debit: bill }, ...Object.entries(revenue).map(([a, v]) => ({ account: a, credit: v })));
      if (d.cash > 0) {
        const water = (await this.prisma.transactionLine.aggregate({ where: { account: { code: 'ar:' + c.id } }, _sum: { debit: true, credit: true } }));
        const wb = (water._sum.debit ?? 0) - (water._sum.credit ?? 0);
        split = DeliveriesService.split(d.cash, wb + bill, (await this.bottles.summary(c.id)).due);
        lines.push({ account: 'cash:' + actor.id, debit: d.cash });
        if (split.water + split.advance) lines.push({ account: 'ar:' + c.id, credit: split.water + split.advance });
        if (split.deposit) lines.push({ account: 'dep:' + c.id, credit: split.deposit });
      }
    }
    const { tx, duplicate } = await this.posting.post(actor, { type: 'counterSale', postingDate: date, branchId, customerId: d.customerId ?? null, amount: d.cash || bill, method: 'cash', clientId: d.clientId,
      note: billed.map((b) => `${b.qty} × ${b.productId}`).join(', '), data: { items: billed, bill, split, walkIn: !d.customerId }, lines });
    if (d.customerId && !duplicate) {
      await this.notify.notify(d.customerId, 'delivery', `Branch refill: ${billed.map((b) => `${b.qty} × ${b.productId === 'OPEN' ? 'L open water' : b.productId === 'R19' ? '19L' : '13L'}`).join(', ')} · PKR ${bill}${d.cash ? ` · paid PKR ${d.cash} cash` : ''}`);
      const r19 = billed.filter((b) => b.productId === 'R19').reduce((s, b) => s + b.qty, 0);
      if (r19) await this.prisma.$transaction((db) => this.loyalty.earn(db, d.customerId!, r19, date, tx.id));
    }
    return { ref: tx.ref, duplicate, bill, split };
  }

  /** Rent out 19L bottles: bottles go to the customer and the deposit is taken in cash. */
  async rentOut(actor: Actor, d: { customerId: string; qty: number; cash: number }) {
    const branchId = this.branchOf(actor);
    const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
    if (!c || c.status !== 'ACTIVE') throw new BadRequestException('Pick an active customer.');
    if (!Number.isInteger(d.qty) || d.qty < 1) throw new BadRequestException('Enter the number of bottles.');
    const date = todayPk();
    const rate = (await this.pricing.customerPrices(c.id, date)).DEP ?? 0;
    const cash = d.cash ?? d.qty * rate;
    if (!Number.isInteger(cash) || cash < 0) throw new BadRequestException('Enter the deposit received.');
    return this.prisma.$transaction(async (db) => {
      const { tx } = await this.posting.postWith(db, actor, { type: 'rental', postingDate: date, branchId, customerId: c.id, amount: cash, method: 'cash', note: `${d.qty} × 19L rented out`, data: { qty: d.qty, rate },
        lines: cash > 0 ? [{ account: 'cash:' + actor.id, debit: cash }, { account: 'dep:' + c.id, credit: cash }] : [], allowNoLines: true });
      await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'rental', qty: d.qty, createdById: actor.id } });
      await this.audit.log(actor, 'Bottles rented out', `${c.number} · ${c.name} · ${d.qty} × 19L · deposit PKR ${cash}`, null, {}, db);
      return { ref: tx.ref, depositNeeded: d.qty * rate, depositReceived: cash };
    });
  }

  /** Rented bottles brought back to the branch: waits for owner/admin approval (bottles and deposit amount). */
  async rentalReturn(actor: Actor, d: { customerId: string; qty: number }) {
    const branchId = this.branchOf(actor);
    const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
    if (!c) throw new NotFoundException('Customer not found.');
    if (!Number.isInteger(d.qty) || d.qty < 1) throw new BadRequestException('Enter the number of bottles.');
    const date = todayPk();
    return this.prisma.$transaction(async (db) => {
      const { tx } = await this.posting.postWith(db, actor, { type: 'bottlesBack', postingDate: date, branchId, customerId: c.id, note: `${d.qty} × 19L received back at the branch`, data: { qty: d.qty }, lines: [], allowNoLines: true });
      await db.bottleMove.create({ data: { customerId: c.id, transactionId: tx.id, postingDate: toDbDate(date), kind: 'return', qty: -d.qty, status: 'PENDING', createdById: actor.id, note: 'Rented bottles returned at the branch' } });
      return { ref: tx.ref, message: `${d.qty} × 19L received. Sent to the owner or admin to approve; the customer's bottles and deposit change once approved.` };
    });
  }
}
