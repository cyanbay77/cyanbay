import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsOptional, IsUUID } from 'class-validator';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { ManagementService } from './management.service';

class ReadDto { @IsOptional() @IsArray() @IsUUID('all', { each: true }) ids?: string[]; }

/** Screens of the management web app. The register and the cash flow tree are owner-only; the admin's figures leave out the Master branch. */
@ApiTags('management') @ApiBearerAuth()
@Controller()
export class ManagementController {
  constructor(private management: ManagementService) {}

  @Get('dashboard/figures') @Roles('OWNER', 'ADMIN') dashboard(@CurrentActor() a: Actor) { return this.management.dashboard(a); }

  /** Off-day bookings, newest first, with what this person has not read yet. */
  @Get('notifications') @Roles('OWNER', 'ADMIN') notifications(@CurrentActor() a: Actor) { return this.management.notifications(a); }
  @Post('notifications/read') @Roles('OWNER', 'ADMIN') read(@CurrentActor() a: Actor, @Body() d: ReadDto) { return this.management.markRead(a, d.ids); }

  @Get('register') @Roles('OWNER') register(@Query() q: { from?: string; to?: string }) { return this.management.register(q); }

  @Get('reports/litres') @Roles('OWNER', 'ADMIN') litres(@CurrentActor() a: Actor, @Query() q: { from?: string; to?: string }) { return this.management.litres(a, q); }
  @Get('reports/meter-daily') @Roles('OWNER', 'ADMIN') meterDaily(@CurrentActor() a: Actor, @Query() q: { from?: string; to?: string }) { return this.management.meterDaily(a, q); }
  @Get('reports/cash-tree') @Roles('OWNER') cashTree(@Query('to') to?: string) { return this.management.cashTree(to); }
  @Get('reports/delivery-plan') @Roles('OWNER', 'ADMIN') plan(@CurrentActor() a: Actor, @Query('date') date?: string) { return this.management.deliveryPlan(a, date); }
  @Get('reports/deactivated') @Roles('OWNER', 'ADMIN') deactivated(@CurrentActor() a: Actor) { return this.management.deactivated(a); }

  @Get('riders') @Roles('OWNER', 'ADMIN') riders(@CurrentActor() a: Actor) { return this.management.riders(a); }
  @Get('riders/:id/activity') @Roles('OWNER', 'ADMIN') activity(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Query('date') date?: string) { return this.management.riderActivity(a, id, date); }

  @Get('customers/table') @Roles('OWNER', 'ADMIN')
  customers(@CurrentActor() a: Actor, @Query() q: { q?: string; areas?: string; statuses?: string; sales?: string; sort?: string; dir?: string; skip?: string; take?: string }) { return this.management.customers(a, q); }
}
