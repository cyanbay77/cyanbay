import { BadRequestException, Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';

/** Prices with effective dates: service area baseline, branch counter prices, and each customer's own copy. */
@Injectable()
export class PricingService {
  constructor(private prisma: PrismaService) {}

  /** Latest price per product with effectiveFrom <= date. */
  private latest(rows: { productId: string; price: number; effectiveFrom: Date }[], date: string) {
    const out: Record<string, number> = {};
    const d = toDbDate(date).getTime();
    for (const r of rows.filter((r) => r.effectiveFrom.getTime() <= d).sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())) out[r.productId] = r.price;
    return out;
  }

  async areaPrices(areaId: string, date = todayPk(), db: Db = this.prisma) {
    return this.latest(await db.areaPrice.findMany({ where: { areaId } }), date);
  }

  async branchPrices(branchId: string, date = todayPk(), db: Db = this.prisma) {
    return this.latest(await db.branchPrice.findMany({ where: { branchId } }), date);
  }

  /** The customer's own prices on a date (falls back to his area's price for products he has no own price for). */
  async customerPrices(customerId: string, date = todayPk(), db: Db = this.prisma) {
    const c = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
    const [area, own] = await Promise.all([
      c.areaId ? this.areaPrices(c.areaId, date, db) : Promise.resolve({} as Record<string, number>),
      db.customerPrice.findMany({ where: { customerId } }),
    ]);
    return { ...area, ...this.latest(own, date) };
  }

  /** What a customer gets off the branch's counter prices on a date, per refill (0 when the owner set none). */
  async customerDiscounts(customerId: string, date = todayPk(), db: Db = this.prisma) {
    return this.latest((await db.customerDiscount.findMany({ where: { customerId } })).map((r) => ({ productId: r.productId, price: r.amount, effectiveFrom: r.effectiveFrom })), date);
  }

  /** Counter price of a refill: the branch's price less the customer's discount, never below 0. */
  async counterPrices(branchId: string, customerId: string | null, date = todayPk(), db: Db = this.prisma) {
    const [base, off] = await Promise.all([this.branchPrices(branchId, date, db), customerId ? this.customerDiscounts(customerId, date, db) : Promise.resolve({} as Record<string, number>)]);
    return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.max(0, v - (off[k] ?? 0))])) as Record<string, number>;
  }

  /** Bottles and caps at the counter: the customer's own prices; walk-ins pay the baseline of the branch's oldest service area. */
  async goodsPrices(branchId: string, customerId: string | null, date = todayPk(), db: Db = this.prisma) {
    if (customerId) return this.customerPrices(customerId, date, db);
    const area = await db.serviceArea.findFirst({ where: { branchId, active: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) ?? await db.serviceArea.findFirst({ where: { active: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return area ? this.areaPrices(area.id, date, db) : {};
  }

  /** Validates a price set: effective today or later, whole rupees, known products. */
  async checkSet(effectiveFrom: string, prices: Record<string, number>, db: Db = this.prisma) {
    if (!isIsoDate(effectiveFrom)) throw new BadRequestException('Pick the effective date.');
    if (effectiveFrom < todayPk()) throw new BadRequestException('Prices can only take effect from today onwards, so past entries keep their prices.');
    const ids = Object.keys(prices || {});
    if (!ids.length) throw new BadRequestException('Enter at least one price.');
    const known = new Set((await db.product.findMany({ select: { id: true } })).map((p) => p.id));
    for (const id of ids) {
      if (!known.has(id)) throw new BadRequestException('Unknown product: ' + id);
      const v = prices[id];
      if (!Number.isInteger(v) || v < 0) throw new BadRequestException('Prices are whole rupees, 0 or more.');
    }
  }

  history(rows: { productId: string; price: number; effectiveFrom: Date; createdAt: Date; setById?: string | null; reason?: string | null }[]) {
    return rows.sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime()).map((r) => ({ productId: r.productId, price: r.price, effectiveFrom: fromDbDate(r.effectiveFrom), setAt: r.createdAt, setById: r.setById ?? null, reason: r.reason ?? null }));
  }
}
