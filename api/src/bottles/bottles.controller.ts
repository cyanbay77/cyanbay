import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { CurrentActor, CustomerAllowed, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { fromDbDate } from '../common/dates';
import { BottlesService } from './bottles.service';
import { BalanceMovesService } from '../money/balance-moves.service';

class DecideDto { @IsInt() @Min(0) qty: number; @IsOptional() @IsInt() @Min(0) depositAmount?: number; @IsOptional() @IsString() reason?: string; @IsOptional() @IsInt() @Min(0) settleAmount?: number; }

@ApiTags('bottles and deposits') @ApiBearerAuth()
@Controller()
export class BottlesController {
  constructor(private bottles: BottlesService, private moves: BalanceMovesService) {}

  @Get('customers/:id/bottles') @Roles('OWNER', 'ADMIN')
  statement(@CurrentActor() a: Actor, @Param('id') id: string) { return this.bottles.statement(a, id); }

  @Get('me/bottles') @CustomerAllowed()
  mine(@CurrentActor() a: Actor) { return this.bottles.statement(a, a.id); }

  /** Returns waiting for approval (more empties than filled given, rented bottles back). */
  @Get('bottle-returns') @Roles('OWNER', 'ADMIN')
  async pending(@CurrentActor() a: Actor) {
    const rows = await this.bottles.pendingReturns();
    const out = [];
    for (const m of rows) out.push({ id: m.id, date: fromDbDate(m.postingDate), kind: m.kind, bottles: Math.abs(m.qty), note: m.note, customer: { id: m.customer.id, number: m.customer.number, name: m.customer.name, phone: m.customer.phone }, canSettle: await this.moves.canSettle(a, m.customerId), preview: await this.bottles.preview(m.id) });
    return out;
  }

  @Get('bottle-returns/:id/preview') @Roles('OWNER', 'ADMIN')
  preview(@Param('id') id: string, @Query('qty') qty?: string, @Query('amount') amount?: string, @Query('settle') settle?: string) {
    return this.bottles.preview(id, qty != null ? Number(qty) : undefined, amount != null && amount !== '' ? Number(amount) : null, Number(settle) || 0);
  }

  /** Approve (all or some, with the deposit amount to post) or reject (qty 0). Can be changed until the day is closed.
   * `settleAmount` pays that much of the water bill from the refundable deposit. */
  @Post('bottle-returns/:id/decide') @Roles('OWNER', 'ADMIN')
  decide(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: DecideDto) { return this.moves.decideReturn(a, id, d); }
}
