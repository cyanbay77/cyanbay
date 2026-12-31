import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Public } from './common/decorators';
import { PrismaService } from './common/prisma.service';
import { AuthGuard } from './common/auth.guard';
import { DbErrorsFilter } from './common/db-errors.filter';
import { SmsService } from './sms/sms.service';
import { AuditService } from './audit/audit.service';
import { AuditController } from './audit/audit.controller';
import { AccountsService } from './ledger/accounts.service';
import { PostingService } from './ledger/posting.service';
import { LedgerService } from './ledger/ledger.service';
import { LedgerController } from './ledger/ledger.controller';
import { AuthService } from './auth/auth.service';
import { AuthController } from './auth/auth.controller';
import { UsersController } from './users/users.controller';
import { PricingService } from './setup/pricing.service';
import { SetupController } from './setup/setup.controller';
import { CustomersService } from './customers/customers.service';
import { CustomersController, MeController } from './customers/customers.controller';
import { DayCloseController } from './day-close/day-close.controller';
import { BottlesService } from './bottles/bottles.service';
import { StatementsService } from './statements/statements.service';
import { BottlesController } from './bottles/bottles.controller';
import { DeliveriesService } from './deliveries/deliveries.service';
import { DeliveriesController } from './deliveries/deliveries.controller';
import { HandoversService } from './handovers/handovers.service';
import { HandoversController } from './handovers/handovers.controller';
import { OffDayService } from './offday/offday.service';
import { OffDayController } from './offday/offday.controller';
import { BalanceMovesService } from './money/balance-moves.service';
import { MoneyService } from './money/money.service';
import { MoneyController } from './money/money.controller';
import { BranchService } from './branch/branch.service';
import { BranchController } from './branch/branch.controller';
import { StockService } from './stock/stock.service';
import { StockController } from './stock/stock.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { NotifyService } from './notify/notify.service';
import { LoyaltyService } from './loyalty/loyalty.service';
import { StoreService } from './store/store.service';
import { PhotosService } from './photos/photos.service';
import { CustAppService } from './custapp/custapp.service';
import { CustAppController, CustAppAdminController } from './custapp/custapp.controller';
import { ReportsService } from './reports/reports.service';
import { ReportsController } from './reports/reports.controller';
import { ManagementService } from './reports/management.service';
import { ManagementController } from './reports/management.controller';
import { RegisterEditService } from './reports/register-edit.service';
import { RegisterEditController } from './reports/register-edit.controller';
import { SetupListsController } from './setup/setup-lists.controller';

@Controller()
class HealthController {
  constructor(private prisma: PrismaService) {}
  @Public() @Get('health')
  async health() { await this.prisma.$queryRaw`SELECT 1`; return { ok: true }; }
}

@Module({
  imports: [JwtModule.register({ global: true, secret: process.env.JWT_SECRET || 'dev-secret-change-me' })],
  controllers: [HealthController, AuthController, UsersController, SetupController, SetupListsController, ManagementController, RegisterEditController, CustomersController, MeController, LedgerController, DayCloseController, AuditController, DeliveriesController, BottlesController, HandoversController, OffDayController, MoneyController, BranchController, StockController, DashboardController, CustAppController, CustAppAdminController, ReportsController],
  providers: [
    PrismaService, SmsService, AuditService, AccountsService, PostingService, LedgerService, AuthService, PricingService, CustomersService, BottlesService, StatementsService, DeliveriesService, HandoversService, OffDayService, BalanceMovesService, MoneyService, BranchService, StockService, NotifyService, LoyaltyService, StoreService, PhotosService, CustAppService, ReportsService, ManagementService, RegisterEditService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: DbErrorsFilter },
  ],
})
export class AppModule {}
