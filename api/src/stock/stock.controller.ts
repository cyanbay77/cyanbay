import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { StockService } from './stock.service';

class BuyItemDto { @IsString() productId: string; @IsInt() @Min(0) qty: number; @IsInt() @Min(0) cost: number; }
class BuyDto { @IsArray() @ValidateNested({ each: true }) @Type(() => BuyItemDto) items: BuyItemDto[]; @IsOptional() @IsIn(['cash', 'jazz', 'bank']) paidFrom?: 'cash' | 'jazz' | 'bank'; @IsOptional() @IsString() note?: string; }
class AdjustDto { @IsString() holder: string; @IsString() productId: string; @IsInt() qty: number; @IsString() reason: string; }

@ApiTags('stock') @ApiBearerAuth()
@Controller('stock')
export class StockController {
  constructor(private stock: StockService) {}
  /** Owner: everyone's; admin: all but the Master branch; branch rep: his branch. */
  @Get() @Roles('OWNER', 'ADMIN', 'BRANCH_REP') summary(@CurrentActor() a: Actor) { return this.stock.summary(a); }
  @Get(':holder/ledger') @Roles('OWNER', 'ADMIN', 'BRANCH_REP') ledger(@CurrentActor() a: Actor, @Param('holder') h: string, @Query('from') from?: string, @Query('to') to?: string) { return this.stock.ledger(a, h, from, to); }
  @Post('purchases') @Roles('OWNER') buy(@CurrentActor() a: Actor, @Body() d: BuyDto) { return this.stock.purchase(a, d); }
  @Post('adjustments') @Roles('OWNER') adjust(@CurrentActor() a: Actor, @Body() d: AdjustDto) { return this.stock.adjust(a, d); }
}
