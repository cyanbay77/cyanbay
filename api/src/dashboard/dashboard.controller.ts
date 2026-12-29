import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor, canViewAll } from '../common/auth.types';
import { todayPk, toDbDate } from '../common/dates';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { ManagementService } from '../reports/management.service';
import { ADM } from '../stock/stock.service';

/** One call for the dashboard: cash by person, JazzCash and bank, approvals waiting, today's deliveries. */
@ApiTags('dashboard') @ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private prisma: PrismaService, private deliveries: DeliveriesService, private management: ManagementService) {}

  @Get() @Roles('OWNER', 'ADMIN', 'ACCOUNTANT')
  async get(@CurrentActor() a: Actor) {
    const owner = a.role === 'OWNER', all = canViewAll(a);
    const bal = await this.prisma.$queryRaw<{ code: string; balance: bigint }[]>`SELECT code, balance FROM account_balances WHERE code LIKE 'cash:%' OR code IN ('jazz','bank','noqr')`;
    const b = (code: string) => Number(bal.find((x) => x.code === code)?.balance ?? 0);
    const users = await this.prisma.user.findMany({ where: { active: true }, include: { branch: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }] });
    const cash = users.filter((u) => u.role !== 'ACCOUNTANT' && (all || (u.role !== 'OWNER' && !u.branch?.isMaster))).map((u) => ({ userId: u.id, name: u.name, role: u.role, branch: u.branch?.name ?? null, cash: b('cash:' + u.id) }));
    if (a.role === 'ACCOUNTANT') return { jazz: b('jazz'), bank: b('bank'), paymentNotices: await this.prisma.paymentNotice.count({ where: { status: 'OPEN' } }), handovers: await this.prisma.handover.count({ where: { status: 'OPEN', toAccount: { not: null } } }) };
    const today = todayPk();
    const route = await this.deliveries.route(a, today);
    const [customers, returns, deact, moves, handovers] = await Promise.all([
      this.prisma.customer.count({ where: { status: 'PENDING' } }),
      this.prisma.bottleMove.count({ where: { status: 'PENDING' } }),
      this.prisma.customer.count({ where: { status: 'DEACTIVATION_REQUESTED' } }),
      this.prisma.transaction.count({ where: { type: 'balMove', status: 'PENDING', ...(owner ? {} : { createdById: a.id }) } }),
      this.prisma.handover.count({ where: { status: 'OPEN', ...(owner ? {} : { OR: [{ toUserId: a.id }, { toHolder: ADM }] }) } }),
    ]);
    const noqr = (await this.deliveries.unallocated()).length;
    const complaints = await this.prisma.complaint.count({ where: { status: 'OPEN' } });
    const storeOrders = await this.prisma.storeOrder.count({ where: { status: 'OPEN' } });
    const txToday = await this.prisma.transaction.findMany({ where: { postingDate: toDbDate(today), status: 'POSTED', method: 'cash', type: { in: ['sale', 'payment', 'counterSale', 'bottleSale', 'noqrSale', 'rental'] } } });
    return {
      date: today, cash, ...(all ? { jazz: b('jazz'), bank: b('bank') } : {}), noqrCash: -b('noqr'),
      approvals: { customers, returns, noqr, handovers, moves, deactivations: deact, complaints, total: customers + returns + noqr + handovers + moves + deact + complaints }, storeOrders, notifications: (await this.management.notifications(a)).unread,
      today: { stops: route.stops.length, delivered: route.stops.filter((s) => s.status === 'delivered').length, pending: route.stops.filter((s) => s.status === 'pending').length, notDelivered: route.stops.filter((s) => s.status === 'not-delivered').length, cashCollected: txToday.reduce((s, t) => s + (t.amount ?? 0), 0) },
    };
  }
}
