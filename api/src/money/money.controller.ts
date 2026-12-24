import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { MoneyService } from './money.service';
import { BalanceMovesService } from './balance-moves.service';

class ExpenseDto { @IsInt() @Min(1) amount: number; @IsString() category: string; @IsString() note: string; @IsOptional() @IsString() clientId?: string; }
class BankDto {
  @IsIn(['jazz', 'bank']) account: 'jazz' | 'bank';
  @IsIn(['receipt', 'expense', 'toOwner']) kind: 'receipt' | 'expense' | 'toOwner';
  @IsInt() @Min(1) amount: number;
  @IsOptional() @IsString() customerId?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) postingDate?: string;
}
class MoveDto { @IsString() customerId: string; @IsIn(['dep2water', 'water2dep']) dir: 'dep2water' | 'water2dep'; @IsInt() @Min(1) amount: number; @IsString() reason: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) postingDate?: string; }
class SettleDto { @IsOptional() @IsInt() @Min(1) amount?: number; @IsOptional() @IsIn(['dep2water', 'water2dep']) dir?: 'dep2water' | 'water2dep'; @IsOptional() @IsString() reason?: string; }

@ApiTags('money') @ApiBearerAuth()
@Controller()
export class MoneyController {
  constructor(private money: MoneyService, private moves: BalanceMovesService) {}

  @Get('expense-categories') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP') categories(@CurrentActor() a: Actor) { return this.money.expenseCategories(a); }
  @Post('expenses') @Roles('OWNER', 'ADMIN', 'BRANCH_REP') expense(@CurrentActor() a: Actor, @Body() d: ExpenseDto) { return this.money.cashExpense(a, d); }
  @Post('bank-entries') @Roles('OWNER', 'ACCOUNTANT') bank(@CurrentActor() a: Actor, @Body() d: BankDto) { return this.money.bankEntry(a, d); }

  @Get('balance-moves/preview') @Roles('OWNER', 'ADMIN')
  preview(@Query('customerId') c: string, @Query('dir') dir: 'dep2water' | 'water2dep', @Query('amount') amount: string) { return this.moves.preview(c, dir, Number(amount) || 0); }
  @Post('balance-moves') @Roles('OWNER', 'ADMIN') move(@CurrentActor() a: Actor, @Body() d: MoveDto) { return this.moves.create(a, d); }
  @Get('balance-moves/pending') @Roles('OWNER', 'ADMIN') pending(@CurrentActor() a: Actor) { return this.moves.pending(a); }
  @Post('balance-moves/:id/:action') @Roles('OWNER', 'ADMIN')
  settle(@CurrentActor() a: Actor, @Param('id') id: string, @Param('action') action: string, @Body() d: SettleDto) { return this.moves.settle(a, id, action as any, d); }
}
