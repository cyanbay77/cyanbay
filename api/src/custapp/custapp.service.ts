import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { BottlesService } from '../bottles/bottles.service';
import { OffDayService } from '../offday/offday.service';
import { NotifyService } from '../notify/notify.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { MoneyService } from '../money/money.service';

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Customer app: home screen, alerts, banners, payment notices, complaints. */
@Injectable()
export class CustAppService {
  constructor(private prisma: PrismaService, private ledger: LedgerService, private bottles: BottlesService, private offday: OffDayService, private notify: NotifyService, private loyalty: LoyaltyService, private money: MoneyService, private audit: AuditService) {}

  /** Everything the home screen shows in one call. */
  async home(actor: Actor) {
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: actor.id }, include: { area: true } });
    const today = todayPk();
    const water = await this.ledger.balance('ar:' + c.id);
    const dep = await this.bottles.summary(c.id);
    let next: string | null = null;
    if (c.status === 'ACTIVE' && c.area?.deliveryDays.length) {
      const deliveredToday = await this.prisma.transaction.count({ where: { customerId: c.id, postingDate: toDbDate(today), type: 'sale' } });
      for (let i = 0; i < 8 && !next; i++) { const d = addDays(today, i); if (c.area.deliveryDays.includes(new Date(d + 'T00:00:00Z').getUTCDay()) && !(i === 0 && deliveredToday)) next = d; }
    }
    const pts = await this.loyalty.walk(c.id);
    return {
      customer: { id: c.id, number: c.number, name: c.name, status: c.status },
      totalToPay: Math.max(0, water) + Math.max(0, dep.due), water, deposit: dep.due, creditLimit: c.creditLimit, bottles: dep.bottles,
      nextDelivery: next, deliveryDays: c.area?.deliveryDays ?? [], areaName: c.area?.name ?? null,
      offDay: await this.offday.mine(actor),
      alerts: await this.alerts(actor, 3),
      banners: await this.banners(c.areaId),
      points: pts.available, pointsExpiringSoon: pts.expiringSoon, pointsExpiringOn: pts.expiringOn,
      blocked: c.status === 'DEACTIVATED' ? 'Your account is deactivated. Deliveries are stopped; you can still pay your balance or return bottles.' : c.status === 'PENDING' ? 'Your account is waiting for approval. We will message you when it is active.' : water > c.creditLimit ? `Your balance of PKR ${water} is over your credit limit of PKR ${c.creditLimit}. Please pay before your next delivery.` : null,
    };
  }

  async alerts(actor: Actor, take = 60) {
    const rows = await this.prisma.notification.findMany({ where: { customerId: actor.id }, orderBy: { createdAt: 'desc' }, take });
    return rows.map((n) => ({ id: n.id, kind: n.kind, text: n.text, at: n.createdAt, read: !!n.readAt }));
  }
  async markRead(actor: Actor) { await this.prisma.notification.updateMany({ where: { customerId: actor.id, readAt: null }, data: { readAt: new Date() } }); return { ok: true }; }

  // ------------------------------------------------------------ banners (owner sets; customers can't dismiss)
  async banners(areaId: string | null) {
    const today = toDbDate(todayPk());
    const rows = await this.prisma.banner.findMany({ where: { active: true, startDate: { lte: today }, endDate: { gte: today } }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    return rows.filter((b) => !b.areaIds.length || (areaId && b.areaIds.includes(areaId))).map((b) => ({ id: b.id, title: b.title, message: b.message, type: b.type, button: b.button, photoUrl: b.photoUrl }));
  }
  async allBanners() { return (await this.prisma.banner.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })).map((b) => ({ ...b, startDate: fromDbDate(b.startDate), endDate: fromDbDate(b.endDate) })); }
  async saveBanner(actor: Actor, id: string | null, d: any) {
    if (d.type && !['offer', 'price', 'notice'].includes(d.type)) throw new BadRequestException('Pick the banner type.');
    if ((d.startDate && !isIsoDate(d.startDate)) || (d.endDate && !isIsoDate(d.endDate))) throw new BadRequestException('Pick the start and end dates.');
    if (d.startDate && d.endDate && d.endDate < d.startDate) throw new BadRequestException('The end date is before the start date.');
    const data = { ...d, startDate: d.startDate ? toDbDate(d.startDate) : undefined, endDate: d.endDate ? toDbDate(d.endDate) : undefined };
    const b = id ? await this.prisma.banner.update({ where: { id }, data }) : await this.prisma.banner.create({ data: { title: d.title, message: d.message ?? '', type: d.type ?? 'notice', startDate: data.startDate ?? toDbDate(todayPk()), endDate: data.endDate ?? toDbDate(addDays(todayPk(), 14)), ...data } });
    await this.audit.log(actor, id ? 'Banner changed' : 'Banner added', b.title);
    return b;
  }

  // ------------------------------------------------------------ payment notices
  async addNotice(actor: Actor, d: { method: 'jazz' | 'bank'; amount: number; reference?: string; paidOn?: string }) {
    if (!['jazz', 'bank'].includes(d.method)) throw new BadRequestException('Pick JazzCash or bank transfer.');
    if (!Number.isInteger(d.amount) || d.amount <= 0) throw new BadRequestException('Enter the amount you paid.');
    const paidOn = d.paidOn || todayPk();
    if (!isIsoDate(paidOn) || paidOn > todayPk()) throw new BadRequestException('Pick the day you paid.');
    const n = await this.prisma.paymentNotice.create({ data: { customerId: actor.id, method: d.method, amount: d.amount, reference: d.reference?.trim() || null, paidOn: toDbDate(paidOn) } });
    return this.noticeView(n);
  }
  noticeView(n: any) { return { id: n.id, method: n.method, amount: n.amount, reference: n.reference, paidOn: fromDbDate(n.paidOn), status: n.status, createdAt: n.createdAt, note: n.note }; }
  async myNotices(actor: Actor) { return (await this.prisma.paymentNotice.findMany({ where: { customerId: actor.id }, orderBy: { createdAt: 'desc' } })).map((n) => this.noticeView(n)); }
  async notices(status = 'OPEN') {
    const rows = await this.prisma.paymentNotice.findMany({ where: { status }, orderBy: { createdAt: 'asc' } });
    const cs = await this.prisma.customer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } } });
    return rows.map((n) => ({ ...this.noticeView(n), customer: (({ id, number, name, phone }) => ({ id, number, name, phone }))(cs.find((c) => c.id === n.customerId)!) }));
  }
  /** Accountant confirms: posts the receipt into JazzCash/bank with the default split. */
  async confirmNotice(actor: Actor, id: string) {
    const n = await this.prisma.paymentNotice.findUnique({ where: { id } });
    if (!n || n.status !== 'OPEN') throw new NotFoundException('Notice not found or already handled.');
    const r = await this.money.bankEntry(actor, { account: n.method as any, kind: 'receipt', amount: n.amount, customerId: n.customerId, reference: n.reference ?? undefined, note: 'Payment notice from the customer app', postingDate: todayPk() });
    await this.prisma.paymentNotice.update({ where: { id }, data: { status: 'CONFIRMED', settledAt: new Date(), settledBy: actor.name } });
    await this.notify.notify(n.customerId, 'payment', `Payment received: PKR ${n.amount} by ${n.method === 'jazz' ? 'JazzCash' : 'bank transfer'}${n.reference ? ' · ' + n.reference : ''}. Thank you.`);
    return r;
  }
  async rejectNotice(actor: Actor, id: string, note?: string) {
    const n = await this.prisma.paymentNotice.findUnique({ where: { id } });
    if (!n || n.status !== 'OPEN') throw new NotFoundException('Notice not found or already handled.');
    await this.prisma.paymentNotice.update({ where: { id }, data: { status: 'NOT_RECEIVED', settledAt: new Date(), settledBy: actor.name, note: note?.trim() || null } });
    await this.notify.notify(n.customerId, 'alert', `Your payment of PKR ${n.amount} by ${n.method === 'jazz' ? 'JazzCash' : 'bank transfer'} was not received. Please check the details or call us on 03-111-128-128.`);
    await this.audit.log(actor, 'Payment notice marked not received', `PKR ${n.amount} · ${n.reference ?? ''}`, note ?? null);
    return { ok: true };
  }

  // ------------------------------------------------------------ complaints (to the admin and owner)
  async complain(actor: Actor, text: string) {
    if (String(text || '').trim().length < 5) throw new BadRequestException('Describe the problem in a few words.');
    const c = await this.prisma.complaint.create({ data: { customerId: actor.id, text: text.trim() } });
    return { id: c.id, status: c.status };
  }
  async myComplaints(actor: Actor) { return this.prisma.complaint.findMany({ where: { customerId: actor.id }, orderBy: { createdAt: 'desc' } }); }
  async complaints(status = 'OPEN') {
    const rows = await this.prisma.complaint.findMany({ where: { status }, orderBy: { createdAt: 'asc' } });
    const cs = await this.prisma.customer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } } });
    return rows.map((r) => ({ ...r, customer: (({ id, number, name, phone }) => ({ id, number, name, phone }))(cs.find((c) => c.id === r.customerId)!) }));
  }
  async closeComplaint(actor: Actor, id: string, reply?: string) {
    const c = await this.prisma.complaint.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date(), closedBy: actor.name, reply: reply?.trim() || null } });
    await this.notify.notify(c.customerId, 'alert', `Your complaint was closed${reply ? ': ' + reply.trim() : '.'}`);
    return c;
  }
}
