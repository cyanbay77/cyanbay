import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { HandoversService } from './handovers.service';

class StockItemDto { @IsString() productId: string; @IsInt() @Min(0) qty: number; }
class CreateDto {
  @IsOptional() @IsIn(['CASH', 'STOCK']) kind?: 'CASH' | 'STOCK';
  @IsOptional() @IsString() toUserId?: string;
  @IsOptional() @IsIn(['jazz', 'bank']) toAccount?: 'jazz' | 'bank';
  @IsOptional() @IsString() tid?: string;
  @IsOptional() @IsInt() @Min(1) amount?: number;
  @IsOptional() @IsString() toHolder?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => StockItemDto) items?: StockItemDto[];
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() clientId?: string;
}
class CollectDto { @IsString() riderId: string; @IsInt() @Min(1) amount: number; @IsOptional() @IsString() note?: string; }
class RejectDto { @IsString() @MinLength(5) reason: string; }

@ApiTags('handovers') @ApiBearerAuth()
@Controller('handovers')
export class HandoversController {
  constructor(private handovers: HandoversService) {}
  /** People this user can hand cash to (riders: admin and owner; admin: owner; owner: admin and reps; reps also other reps). */
  @Get('receivers') @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER') receivers(@CurrentActor() a: Actor) { return this.handovers.receivers(a); }
  /** Everyone this user can hand cash or stock to, and the accounts a branch rep can deposit into. */
  @Get('parties') @Roles('BRANCH_REP', 'ADMIN', 'OWNER') parties(@CurrentActor() a: Actor) { return this.handovers.parties(a); }
  @Post() @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER') create(@CurrentActor() a: Actor, @Body() d: CreateDto) { return this.handovers.create(a, d); }
  @Get() @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER', 'ACCOUNTANT') list(@CurrentActor() a: Actor, @Query('status') status?: string, @Query('from') from?: string, @Query('to') to?: string) { return this.handovers.list(a, { status, from, to }); }
  /** Cash taken from a rider in person: posted at once. */
  @Post('collect') @Roles('ADMIN', 'OWNER') collect(@CurrentActor() a: Actor, @Body() d: CollectDto) { return this.handovers.collect(a, d); }
  @Post(':id/accept') @Roles('ADMIN', 'OWNER', 'BRANCH_REP', 'ACCOUNTANT') accept(@CurrentActor() a: Actor, @Param('id') id: string) { return this.handovers.accept(a, id); }
  @Post(':id/reject') @Roles('ADMIN', 'OWNER', 'BRANCH_REP', 'ACCOUNTANT') reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: RejectDto) { return this.handovers.reject(a, id, d.reason); }
  @Post(':id/cancel') @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER') cancel(@CurrentActor() a: Actor, @Param('id') id: string) { return this.handovers.cancel(a, id); }
}
