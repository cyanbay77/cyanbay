import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { CurrentActor, CustomerAllowed, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { OffDayService } from './offday.service';

class BookDto { @Matches(/^\d{4}-\d{2}-\d{2}$/) forDate: string; @IsInt() @Min(1) qty: number; }
class CancelDto { @IsOptional() @IsString() reason?: string; }

@ApiTags('off-day deliveries') @ApiBearerAuth()
@Controller()
export class OffDayController {
  constructor(private offday: OffDayService) {}
  @Post('me/offday') @CustomerAllowed() book(@CurrentActor() a: Actor, @Body() d: BookDto) { return this.offday.book(a, d.forDate, d.qty); }
  @Get('me/offday') @CustomerAllowed() mine(@CurrentActor() a: Actor) { return this.offday.mine(a); }
  @Post('me/offday/:id/cancel') @CustomerAllowed() cancelMine(@CurrentActor() a: Actor, @Param('id') id: string) { return this.offday.cancel(a, id); }
  @Get('offday') @Roles('OWNER', 'ADMIN') list(@Query('from') from?: string) { return this.offday.list({ from }); }
  @Post('offday/:id/cancel') @Roles('OWNER', 'ADMIN') cancel(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: CancelDto) { return this.offday.cancel(a, id, d.reason); }
}
