import { Body, Controller, Get, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { ReportsService } from './reports.service';

class MeterDto { @IsString() branchId: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string; @IsInt() @Min(0) reading: number; @IsOptional() @IsString() note?: string; }
class SegmentDto {
  @IsOptional() @IsInt() newDays?: number; @IsOptional() @IsInt() slippingDays?: number; @IsOptional() @IsInt() lostDays?: number;
  @IsOptional() @IsInt() heavyPerMonth?: number; @IsOptional() @IsInt() regularPerMonth?: number; @IsOptional() @IsInt() dropPct?: number;
}

/** Reports (by posting date, Pakistan dates). P&L, cash flow and month-end are owner-only; the admin's reports leave out the Master branch. */
@ApiTags('reports') @ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private reports: ReportsService) {}

  @Get('pnl') @Roles('OWNER') pnl(@Query('from') from: string, @Query('to') to: string) { return this.reports.pnl(from, to); }
  @Get('cashflow') @Roles('OWNER') cashflow(@Query('to') to?: string) { return this.reports.cashflow(to); }
  @Get('month-end') @Roles('OWNER') monthEnd(@Query('month') m?: string) { return this.reports.monthEnd(m); }
  @Get('trial-balance') @Roles('OWNER') tb(@Query('asOf') d: string) { return this.reports.trialBalance(d); }

  @Get('water') @Roles('OWNER', 'ADMIN') water(@CurrentActor() a: Actor, @Query() q: { from?: string; to?: string; group?: string; branch?: string }) { return this.reports.water(a, q); }
  @Get('branches') @Roles('OWNER', 'ADMIN') branches(@CurrentActor() a: Actor, @Query() q: { from?: string; to?: string }) { return this.reports.branches(a, q); }
  @Get('areas') @Roles('OWNER', 'ADMIN') areas(@CurrentActor() a: Actor, @Query() q: { from?: string; to?: string }) { return this.reports.areas(a, q); }
  @Get('balances') @Roles('OWNER', 'ADMIN') balances(@CurrentActor() a: Actor, @Query() q: { area?: string }) { return this.reports.balances(a, q); }
  @Get('segments') @Roles('OWNER', 'ADMIN') segments(@CurrentActor() a: Actor, @Query() q: { asOf?: string; area?: string }) { return this.reports.segments(a, q); }
  @Get('segments/settings') @Roles('OWNER', 'ADMIN') segSettings() { return this.reports.segmentSettings(); }
  @Put('segments/settings') @Roles('OWNER') setSeg(@CurrentActor() a: Actor, @Body() d: SegmentDto) { return this.reports.setSegmentSettings(a, d); }
  @Get('map') @Roles('OWNER', 'ADMIN') map(@CurrentActor() a: Actor, @Query() q: { date?: string; area?: string }) { return this.reports.map(a, q); }

  @Get('meter') @Roles('OWNER', 'ADMIN', 'BRANCH_REP') meter(@CurrentActor() a: Actor, @Query('branch') b?: string) { return this.reports.meterReadings(a, b); }
  @Post('meter') @Roles('OWNER', 'ADMIN', 'BRANCH_REP') addMeter(@CurrentActor() a: Actor, @Body() d: MeterDto) { return this.reports.addMeterReading(a, d); }
}
