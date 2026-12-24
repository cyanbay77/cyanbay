import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { LedgerService } from './ledger.service';
import { PostingService } from './posting.service';
import { AuditService } from '../audit/audit.service';

class JournalLineDto {
  @IsString() account: string;
  @IsOptional() @IsInt() @Min(0) debit?: number;
  @IsOptional() @IsInt() @Min(0) credit?: number;
}
class JournalDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) postingDate: string;
  @IsString() @MinLength(5) reason: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => JournalLineDto) lines: JournalLineDto[];
}
class AdjustDto {
  @IsString() holder: string;
  @IsIn(['in', 'out']) dir: 'in' | 'out';
  @IsInt() @Min(1) amount: number;
  @IsString() @MinLength(5) note: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
}

@ApiTags('ledger') @ApiBearerAuth()
@Controller('ledger')
export class LedgerController {
  constructor(private ledger: LedgerService, private posting: PostingService, private audit: AuditService) {}

  @Get('accounts') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER')
  accounts(@CurrentActor() actor: Actor) { return this.ledger.listAccounts(actor); }

  @Get('accounts/:code') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER')
  account(@CurrentActor() actor: Actor, @Param('code') code: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.ledger.ledger(actor, code, from, to);
  }

  @Post('adjust') @Roles('OWNER')
  adjust(@CurrentActor() actor: Actor, @Body() d: AdjustDto) { return this.ledger.adjust(actor, d); }

  /** Owner's manual journal entry (corrections, opening balances). Lines must balance. */
  @Post('journal') @Roles('OWNER')
  async journal(@CurrentActor() actor: Actor, @Body() dto: JournalDto) {
    const { tx } = await this.posting.post(actor, { type: 'journal', postingDate: dto.postingDate, note: dto.reason, lines: dto.lines });
    await this.audit.log(actor, 'Journal entry posted', tx.ref, dto.reason, { lines: dto.lines });
    return { ref: tx.ref, id: tx.id };
  }
}
