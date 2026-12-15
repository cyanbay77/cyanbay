import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PricingService } from '../setup/pricing.service';
import { NotifyService } from '../notify/notify.service';

export const OFFDAY_SAME_DAY_CUTOFF = '17:00'; // Pakistan time
const MAX_BOTTLES = 50;

function pkTime(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
}

/**
 * Off-day deliveries booked by the customer for a day that is not his area's delivery day.
 * No approval and no credit-limit check (owner, 15 Dec). One booking per day. The customer can cancel until it is delivered.
 * Nothing is charged until the rider delivers it.
 */
@Injectable()
export class OffDayService {
  constructor(private prisma: PrismaService, private pricing: PricingService, private audit: AuditService, private notify: NotifyService) {}

  async book(actor: Actor, forDate: string, qty: number, now = new Date()) {
    if (actor.kind !== 'customer') throw new ForbiddenException();
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: actor.id }, include: { area: true } });
    if (c.status !== 'ACTIVE' || !c.area) throw new BadRequestException('Your account is not active.');
    const today = todayPk(now);
    if (!isIsoDate(forDate) || forDate < today) throw new BadRequestException('Pick a day from today onwards.');
    if (c.area.deliveryDays.includes(new Date(forDate + 'T00:00:00Z').getUTCDay())) throw new BadRequestException('That is already your scheduled delivery day.');
    if (forDate === today && pkTime(now) >= OFFDAY_SAME_DAY_CUTOFF) throw new BadRequestException('Same-day bookings close at 5:00 pm. Pick tomorrow or later.');
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_BOTTLES) throw new BadRequestException(`Pick 1 to ${MAX_BOTTLES} bottles.`);
    const existing = await this.prisma.offDayBooking.findFirst({ where: { customerId: c.id, forDate: toDbDate(forDate), status: { in: ['BOOKED', 'DELIVERED'] } } });
    if (existing) throw new BadRequestException('You already have an off-day delivery booked for that day. Cancel it first to book again.');
    const p = await this.pricing.customerPrices(c.id, forDate);
    const unit = (p.R19 ?? 0) + (p.OFF ?? 0);
    const b = await this.prisma.offDayBooking.create({ data: { customerId: c.id, forDate: toDbDate(forDate), qty, unitPrice: unit, amount: unit * qty } });
    await this.notify.notify(c.id, 'offday', `Off-day delivery booked: ${qty} × 19L for ${forDate} · PKR ${unit * qty}`);
    return this.view(b);
  }

  /** The customer's upcoming bookings (today and later) for the home screen. */
  async mine(actor: Actor) {
    const rows = await this.prisma.offDayBooking.findMany({ where: { customerId: actor.id, forDate: { gte: toDbDate(todayPk()) }, status: { in: ['BOOKED', 'DELIVERED'] } }, orderBy: { forDate: 'asc' } });
    return rows.map((b) => this.view(b));
  }

  async cancel(actor: Actor, id: string, reason?: string) {
    const b = await this.prisma.offDayBooking.findUnique({ where: { id }, include: { customer: true } });
    if (!b) throw new NotFoundException('Booking not found.');
    const byCustomer = actor.kind === 'customer';
    if (byCustomer && b.customerId !== actor.id) throw new NotFoundException('Booking not found.');
    if (!byCustomer && !['OWNER', 'ADMIN'].includes(actor.role!)) throw new ForbiddenException();
    if (b.status === 'DELIVERED') throw new BadRequestException('This delivery has already been made.');
    if (b.status !== 'BOOKED') throw new BadRequestException('This booking can no longer be cancelled.');
    const why = String(reason || '').trim();
    if (!byCustomer && why.length < 5) throw new BadRequestException('Write the reason (a few words). The customer sees it.');
    const u = await this.prisma.offDayBooking.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: byCustomer ? 'customer' : actor.name, cancelReason: why || null } });
    await this.notify.notify(b.customerId, 'offday', `Off-day delivery for ${fromDbDate(b.forDate)} cancelled ${byCustomer ? 'by you' : 'by Cyan Bay' + (why ? ': ' + why : '')}. Nothing was charged.`);
    await this.audit.log(actor, 'Off-day delivery cancelled', `${b.ref} · ${b.customer.number} · ${b.customer.name} · ${b.qty} × 19L on ${fromDbDate(b.forDate)}`, why || null);
    return this.view(u);
  }

  /** Owner/admin list (notifications page). */
  async list(q: { from?: string }) {
    const rows = await this.prisma.offDayBooking.findMany({ where: { createdAt: q.from ? { gte: new Date(q.from + 'T00:00:00+05:00') } : undefined }, include: { customer: true }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((b) => ({ ...this.view(b), customer: { id: b.customer.id, number: b.customer.number, name: b.customer.name, phone: b.customer.phone } }));
  }

  view(b: any) {
    return { id: b.id, ref: b.ref, forDate: fromDbDate(b.forDate), qty: b.qty, unitPrice: b.unitPrice, amount: b.amount, status: b.status, createdAt: b.createdAt, cancelledAt: b.cancelledAt, cancelledBy: b.cancelledBy, cancelReason: b.cancelReason, canCancel: b.status === 'BOOKED' };
  }
}
