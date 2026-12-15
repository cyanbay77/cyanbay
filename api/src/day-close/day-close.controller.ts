import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor, closeRoleFor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PostingService } from '../ledger/posting.service';
import { DeliveriesService } from '../deliveries/deliveries.service';

class CloseDto { @Matches(/^\d{4}-\d{2}-\d{2}$/) date: string; @IsOptional() @IsObject() counts?: Record<string, unknown>; }
class ReopenDto { @IsString() role: string; @Matches(/^\d{4}-\d{2}-\d{2}$/) date: string; @IsString() @MinLength(5) reason: string; }

/**
 * Day close. Each role closes its own day; closing locks every entry with that lock role and posting date
 * (PostgreSQL refuses changes). Only the owner reopens, with a reason kept in the audit log.
 * Checks that must pass before closing (reconciliation, approvals, undelivered stops) are added with their features.
 */
@ApiTags('day close') @ApiBearerAuth()
@Controller('day-close')
export class DayCloseController {
  constructor(private prisma: PrismaService, private audit: AuditService, private ledger: LedgerService, private posting: PostingService, private deliveries: DeliveriesService) {}

  private async roles(): Promise<{ role: string; name: string }[]> {
    const reps = await this.prisma.user.findMany({ where: { role: 'BRANCH_REP', active: true }, include: { branch: true } });
    return [{ role: 'owner', name: 'Owner' }, { role: 'admin', name: 'Admin' }, { role: 'accountant', name: 'Accountant' }, ...reps.map((r) => ({ role: 'rep:' + r.id, name: `Branch rep ${r.name}${r.branch ? ' (' + r.branch.name + ')' : ''}` }))];
  }

  @Get('status') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP')
  async status(@CurrentActor() a: Actor, @Query('date') date?: string) {
    const d = date && isIsoDate(date) ? date : todayPk();
    const mine = closeRoleFor(a);
    const all = await this.roles();
    const visible = a.role === 'OWNER' || a.role === 'ADMIN' ? all : all.filter((r) => r.role === mine);
    const rows = [];
    for (const r of visible) {
      const last = await this.prisma.dayClose.findFirst({ where: { role: r.role, date: toDbDate(d) }, orderBy: { closedAt: 'desc' } });
      rows.push({ role: r.role, name: r.name, closed: !!last && !last.reopenedAt, closedAt: last?.closedAt ?? null, reopenedAt: last?.reopenedAt ?? null, reopenReason: last?.reopenReason ?? null, mine: r.role === mine });
    }
    return { date: d, rows };
  }

  @Post() @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP')
  async close(@CurrentActor() a: Actor, @Body() d: CloseDto) {
    const role = closeRoleFor(a);
    if (!role) throw new ForbiddenException('Riders have no day close.');
    if (d.date > todayPk()) throw new BadRequestException('You cannot close a future day.');
    const open = await this.prisma.dayClose.findFirst({ where: { role, date: toDbDate(d.date), reopenedAt: null } });
    if (open) throw new BadRequestException('Already closed.');
    if (role === 'admin') {
      // the admin can't close while bottle returns wait for approval or no-QR sales are unallocated
      const returns = await this.prisma.bottleMove.count({ where: { status: 'PENDING', postingDate: { lte: toDbDate(d.date) } } });
      if (returns) throw new BadRequestException(`${returns} bottle return${returns > 1 ? 's need' : ' needs'} owner or admin approval before the day can close.`);
      const noqr = (await this.prisma.transaction.findMany({ where: { type: 'noqrSale', postingDate: { lte: toDbDate(d.date) } } })).filter((t: any) => !t.data?.allocatedTo).length;
      if (noqr) throw new BadRequestException(`${noqr} no-QR sale${noqr > 1 ? 's are' : ' is'} not allocated to a customer yet.`);
      const pending = (await this.deliveries.route(a, d.date)).stops.filter((s) => s.status === 'pending');
      if (pending.length) throw new BadRequestException(`${pending.length} planned stop${pending.length > 1 ? 's were' : ' was'} not delivered. Record the reason for each before closing.`);
    }
    let shortage: { code: string; diff: number } | null = null;
    if (role === 'accountant') {
      // JazzCash and bank must match their statements 100% before the accountant closes
      const off = [];
      for (const k of ['jazz', 'bank']) {
        const book = await this.ledger.balance(k, d.date);
        const v = d.counts?.[k];
        if (typeof v !== 'number') throw new BadRequestException(`Enter the ${k === 'jazz' ? 'JazzCash' : 'bank'} statement balance.`);
        if (v !== book) off.push(`${k === 'jazz' ? 'JazzCash' : 'Bank'} is PKR ${book} in the books but PKR ${v} on the statement`);
      }
      if (off.length) throw new BadRequestException(off.join('; ') + '. Post or correct the missing entries first.');
    }
    if (role.startsWith('rep:')) {
      // the rep counts his cash; a difference goes to the shortage register
      const v = d.counts?.cash;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new BadRequestException('Count your cash and enter it.');
      const book = await this.ledger.balance('cash:' + a.id);
      if (v !== book) shortage = { code: 'cash:' + a.id, diff: v - book };
    }
    if (shortage) {
      const s = shortage;
      await this.posting.post(a, { type: 'shortage', postingDate: d.date, amount: Math.abs(s.diff), note: s.diff < 0 ? 'Cash short at day close' : 'Cash over at day close', data: { counted: d.counts?.cash },
        lines: s.diff < 0 ? [{ account: 'exp:shortage', debit: -s.diff }, { account: s.code, credit: -s.diff }] : [{ account: s.code, debit: s.diff }, { account: 'exp:shortage', credit: s.diff }] });
    }
    const c = await this.prisma.$transaction(async (db) => {
      const c = await db.dayClose.create({ data: { role, date: toDbDate(d.date), closedById: a.id, counts: (d.counts ?? {}) as any } });
      await this.audit.log(a, 'Day closed', `${role} · ${d.date}`, null, d.counts ?? {}, db);
      if (role === 'admin') {
        // customers are alerted about missed deliveries only once the admin closes the day
        const toAlert = await db.visit.findMany({ where: { date: toDbDate(d.date), notifiedAt: null, code: { in: ['not-home', 'not-needed'] } } });
        for (const v of toAlert) await db.notification.create({ data: { customerId: v.customerId, kind: 'alert', text: v.code === 'not-home' ? 'Our rider came to deliver today but you were not at home. Call us or book an off-day delivery if you need water.' : 'No delivery today: you told us you did not need water. We will come on your next delivery day.' } });
        await db.visit.updateMany({ where: { id: { in: toAlert.map((v) => v.id) } }, data: { notifiedAt: new Date() } });
        const missed = await db.visit.findMany({ where: { date: toDbDate(d.date), offDayBookingId: { not: null } } });
        for (const v of missed) await db.offDayBooking.updateMany({ where: { id: v.offDayBookingId!, status: 'BOOKED' }, data: { status: 'NOT_DELIVERED' } });
      }
      return c;
    });
    return { role, date: fromDbDate(c.date), closedAt: c.closedAt, shortage: shortage?.diff ?? 0 };
  }

  @Post('reopen') @Roles('OWNER')
  async reopen(@CurrentActor() a: Actor, @Body() d: ReopenDto) {
    const c = await this.prisma.dayClose.findFirst({ where: { role: d.role, date: toDbDate(d.date), reopenedAt: null } });
    if (!c) throw new BadRequestException('That day is not closed.');
    await this.prisma.$transaction(async (db) => {
      await db.dayClose.update({ where: { id: c.id }, data: { reopenedAt: new Date(), reopenedById: a.id, reopenReason: d.reason.trim() } });
      await this.audit.log(a, 'Day reopened', `${d.role} · ${d.date}`, d.reason.trim(), {}, db);
    });
    return { ok: true };
  }
}
