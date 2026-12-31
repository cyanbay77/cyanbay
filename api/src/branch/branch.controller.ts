import { Body, Controller, Get, Param, Patch, Post, Query, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { PhotoUrlInterceptor } from '../photos/photo-url.interceptor';
import { BranchService, LocationStatus } from './branch.service';

class ItemDto { @IsString() productId: string; @IsInt() @Min(0) qty: number; }
class SaleDto { @IsOptional() @IsString() customerId?: string; @IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items: ItemDto[]; @IsInt() @Min(0) cash: number; @IsOptional() @IsInt() @Min(0) bill?: number; @IsOptional() @IsString() clientId?: string; }
class PaymentDto { @IsString() customerId: string; @IsInt() @Min(1) amount: number; @IsOptional() @IsString() clientId?: string; }
class RentDto { @IsString() customerId: string; @IsInt() @Min(1) qty: number; @IsOptional() @IsInt() @Min(0) cash?: number; }
class ReturnDto { @IsString() customerId: string; @IsInt() @Min(1) qty: number; @IsOptional() @IsInt() @Min(0) cash?: number; @IsOptional() @IsString() clientId?: string; }
class ExpenseDto { @IsInt() @Min(1) amount: number; @IsString() category: string; @IsString() note: string; @IsOptional() @IsString() clientId?: string; }
class EditDto {
  @ValidateIf((d) => d.customerId != null) @IsString() customerId?: string | null; // null = walk-in
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items?: ItemDto[];
  @IsOptional() @IsInt() @Min(0) cash?: number;
  @IsOptional() @IsInt() @Min(0) bill?: number;
  @IsOptional() @IsInt() @Min(1) amount?: number;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() note?: string;
}
class LocationDto {
  @IsIn(['ON', 'BLOCKED', 'UNAVAILABLE', 'OFF']) status: LocationStatus;
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsNumber() @Min(0) accuracy?: number;
}
class CustomerDto { @IsString() customerId: string; }

/** The branch rep's app. */
@ApiTags('branch counter') @ApiBearerAuth()
@Controller('branch') @Roles('BRANCH_REP')
export class BranchController {
  constructor(private branch: BranchService) {}
  @Get('home') home(@CurrentActor() a: Actor) { return this.branch.home(a); }
  @Post('location') location(@CurrentActor() a: Actor, @Body() d: LocationDto) { return this.branch.setLocation(a, d); }
  @Get('customers/:number') customer(@CurrentActor() a: Actor, @Param('number') n: string) { return this.branch.customerView(a, n); }
  @Post('blocked-sales') blocked(@CurrentActor() a: Actor, @Body() d: CustomerDto) { return this.branch.blockedSale(a, d.customerId); }

  /** Water refills, or bottles and caps from stock (not both in one entry). */
  @Post('counter-sales') sale(@CurrentActor() a: Actor, @Body() d: SaleDto) { return this.branch.sale(a, d); }
  @Post('payments') payment(@CurrentActor() a: Actor, @Body() d: PaymentDto) { return this.branch.payment(a, d); }
  @Post('rentals') rent(@CurrentActor() a: Actor, @Body() d: RentDto) { return this.branch.rentOut(a, d); }
  @Post('rental-returns') ret(@CurrentActor() a: Actor, @Body() d: ReturnDto) { return this.branch.rentalReturn(a, d); }
  /** Cash given back from the customer's wallet: approved deposit, then water advance. The wallet cannot go below 0. */
  @Post('refunds') refund(@CurrentActor() a: Actor, @Body() d: PaymentDto) { return this.branch.refund(a, d); }
  @Post('expenses') expense(@CurrentActor() a: Actor, @Body() d: ExpenseDto) { return this.branch.expense(a, d); }

  @Get('entries') entries(@CurrentActor() a: Actor) { return this.branch.entries(a); }
  /** The rep corrects his own sale, payment or expense while that day is open. */
  @Patch('entries/:id') edit(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: EditDto) { return this.branch.edit(a, id, d); }
  @Get('ledger') ledger(@CurrentActor() a: Actor, @Query('from') from?: string, @Query('to') to?: string) { return this.branch.ledger(a, from, to); }
  @Get('stock-ledger') stockLedger(@CurrentActor() a: Actor, @Query('from') from?: string, @Query('to') to?: string) { return this.branch.stockLedger(a, from, to); }
  @Get('close') closeInfo(@CurrentActor() a: Actor) { return this.branch.closeInfo(a); }
  @Get('store') @UseInterceptors(PhotoUrlInterceptor) shop() { return this.branch.shop(); }
}
