import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { todayPk } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';
import { LedgerService } from '../ledger/ledger.service';

/**
 * Cash handed from one person to another. It stays with the sender (in transit) until the receiver accepts;
 * only then is it posted, on the day it is accepted. The receiver can reject (with a reason); the sender can cancel while open.
 * Riders and branch reps hand over to the admin or the owner; the admin hands over to the owner.
 */
@Injectable()
export class HandoversService {
  constructor(private prisma: PrismaService, private posting: PostingService, private ledger: LedgerService, private audit: AuditService) {}

  async create(actor: Actor, d: { toUserId: string; amount: number; note?: string; clientId?: string }) {
    if (d.clientId) { const dup = await this.prisma.handover.findUnique({ where: { clientId: d.clientId } }); if (dup) return dup; }
    if (!Number.isInteger(d.amount) || d.amount <= 0) throw new BadRequestException('Enter the amount in whole rupees.');
    const to = await this.prisma.user.findUnique({ where: { id: d.toUserId } });
    if (!to || !to.active || to.id === actor.id) throw new BadRequestException('Pick who receives the cash.');
    const allowed = actor.role === 'ADMIN' ? ['OWNER'] : ['ADMIN', 'OWNER'];
    if (!allowed.includes(to.role)) throw new BadRequestException('Cash can be handed over to ' + (actor.role === 'ADMIN' ? 'the owner.' : 'the admin or the owner.'));
    const bal = await this.ledger.balance('cash:' + actor.id);
    const open = (await this.prisma.handover.aggregate({ where: { fromUserId: actor.id, status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0;
    if (d.amount > bal - open) throw new BadRequestException(`Only PKR ${bal - open} cash is free to hand over.`);
    const h = await this.prisma.handover.create({ data: { fromUserId: actor.id, toUserId: to.id, amount: d.amount, note: d.note?.trim() || null, clientId: d.clientId ?? null } });
    await this.audit.log(actor, 'Handover sent', `${h.ref} · PKR ${h.amount} to ${to.name}`);
    return h;
  }

  async receivers(actor: Actor) {
    const roles = actor.role === 'ADMIN' ? ['OWNER'] : ['ADMIN', 'OWNER'];
    const us = await this.prisma.user.findMany({ where: { active: true, role: { in: roles as any } }, orderBy: { role: 'asc' } });
    return us.map((u) => ({ id: u.id, name: u.name, role: u.role }));
  }

  async list(actor: Actor, q: { status?: string }) {
    const where: any = q.status ? { status: q.status } : {};
    if (actor.role !== 'OWNER') where.OR = [{ fromUserId: actor.id }, { toUserId: actor.id }];
    const rows = await this.prisma.handover.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId]))] } } });
    const name = (id: string) => users.find((u) => u.id === id)?.name ?? '';
    return rows.map((r) => ({ ...r, from: name(r.fromUserId), to: name(r.toUserId), ageHours: Math.round((Date.now() - r.createdAt.getTime()) / 36e5 * 10) / 10, canAccept: r.status === 'OPEN' && (r.toUserId === actor.id || actor.role === 'OWNER'), canCancel: r.status === 'OPEN' && r.fromUserId === actor.id }));
  }

  async accept(actor: Actor, id: string) {
    const h = await this.open(id);
    if (h.toUserId !== actor.id && actor.role !== 'OWNER') throw new ForbiddenException('Only the receiver accepts.');
    return this.prisma.$transaction(async (db) => {
      const { tx } = await this.posting.postWith(db, actor, { type: 'handover', postingDate: todayPk(), amount: h.amount, note: `${h.ref} accepted`, data: { handover: h.ref },
        lines: [{ account: 'cash:' + h.toUserId, debit: h.amount }, { account: 'cash:' + h.fromUserId, credit: h.amount }] });
      const u = await db.handover.update({ where: { id }, data: { status: 'ACCEPTED', settledAt: new Date(), settledById: actor.id, transactionId: tx.id } });
      await this.audit.log(actor, 'Handover accepted', `${h.ref} · PKR ${h.amount}`, null, {}, db);
      return u;
    });
  }

  async reject(actor: Actor, id: string, reason: string) {
    const h = await this.open(id);
    if (h.toUserId !== actor.id && actor.role !== 'OWNER') throw new ForbiddenException('Only the receiver rejects.');
    if (String(reason || '').trim().length < 5) throw new BadRequestException('Write the reason (a few words).');
    const u = await this.prisma.handover.update({ where: { id }, data: { status: 'REJECTED', settledAt: new Date(), settledById: actor.id, reason: reason.trim() } });
    await this.audit.log(actor, 'Handover rejected', `${h.ref} · PKR ${h.amount}`, reason);
    return u;
  }

  async cancel(actor: Actor, id: string) {
    const h = await this.open(id);
    if (h.fromUserId !== actor.id) throw new ForbiddenException('Only the sender cancels.');
    const u = await this.prisma.handover.update({ where: { id }, data: { status: 'CANCELLED', settledAt: new Date(), settledById: actor.id } });
    await this.audit.log(actor, 'Handover cancelled', `${h.ref} · PKR ${h.amount}`);
    return u;
  }

  private async open(id: string) {
    const h = await this.prisma.handover.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Handover not found.');
    if (h.status !== 'OPEN') throw new BadRequestException(`${h.ref} is already ${h.status.toLowerCase()}.`);
    return h;
  }
}
