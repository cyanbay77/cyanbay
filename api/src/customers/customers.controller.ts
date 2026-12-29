import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Min, MinLength } from 'class-validator';
import { CustomerStatus } from '../generated/prisma/enums';
import { CurrentActor, CustomerAllowed, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { CustomersService } from './customers.service';
import { StatementsService } from '../statements/statements.service';

class CreateCustomerDto {
  @IsString() @MinLength(2) name: string;
  @IsString() phone: string;
  @IsString() areaId: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() idn?: string;
  @IsOptional() @IsBoolean() commercial?: boolean;
  @IsOptional() @IsUUID() salesPersonId?: string;
  @IsOptional() @IsInt() @Min(0) creditLimit?: number;
  @IsOptional() @IsInt() @Min(0) overpayLimit?: number;
}
class ApproveDto {
  @IsString() areaId: string;
  @IsOptional() @IsInt() @Min(0) openingBottles?: number;
  @IsOptional() @IsObject() prices?: Record<string, number>;
  @IsOptional() @IsInt() @Min(0) creditLimit?: number;
  @IsOptional() @IsInt() @Min(0) overpayLimit?: number;
  @IsOptional() @IsBoolean() commercial?: boolean;
  @IsOptional() @IsString() payStyle?: string;
}
class ReasonDto { @IsString() @MinLength(5) reason: string; }
class OptReasonDto { @IsOptional() @IsString() reason?: string; }
class UpdateCustomerDto {
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() areaId?: string;
  @IsOptional() @IsString() idn?: string;
  @IsOptional() @IsInt() @Min(0) creditLimit?: number;
  @IsOptional() @IsInt() @Min(0) overpayLimit?: number;
  @IsOptional() @IsBoolean() commercial?: boolean;
  @IsOptional() @IsString() payStyle?: string;
  @IsOptional() @IsNumber() pinLat?: number;
  @IsOptional() @IsNumber() pinLng?: number;
  @IsOptional() @IsUUID() salesPersonId?: string | null;
}
class PricesDto { @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string; @IsObject() prices: Record<string, number>; @IsString() @MinLength(5) reason: string; }

@ApiTags('customers') @ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private customers: CustomersService, private statements: StatementsService) {}

  @Get() @Roles('OWNER', 'ADMIN', 'BRANCH_REP', 'RIDER')
  list(@CurrentActor() a: Actor, @Query('q') q?: string, @Query('status') status?: CustomerStatus, @Query('areaId') areaId?: string, @Query('take') take?: string, @Query('skip') skip?: string) {
    return this.customers.list(a, { q, status, areaId, take: take ? Number(take) : undefined, skip: skip ? Number(skip) : undefined });
  }

  @Get(':id') @Roles('OWNER', 'ADMIN', 'BRANCH_REP', 'RIDER')
  get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.customers.get(a, id); }

  @Post() @Roles('OWNER', 'ADMIN')
  create(@CurrentActor() a: Actor, @Body() d: CreateCustomerDto) { return this.customers.create(a, d); }

  @Patch(':id') @Roles('OWNER')
  update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: UpdateCustomerDto) { return this.customers.update(a, id, d); }

  @Post(':id/approve') @Roles('OWNER')
  approve(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ApproveDto) { return this.customers.approve(a, id, d); }

  @Post(':id/reject') @Roles('OWNER')
  reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ReasonDto) { return this.customers.reject(a, id, d.reason); }

  @Post(':id/review-again') @Roles('OWNER')
  reviewAgain(@CurrentActor() a: Actor, @Param('id') id: string) { return this.customers.reviewAgain(a, id); }

  /** A new temporary password to give to the customer. It is in this answer only and never shown again. */
  @Post(':id/temporary-password') @Roles('OWNER')
  temporaryPassword(@CurrentActor() a: Actor, @Param('id') id: string) { return this.customers.temporaryPassword(a, id); }

  @Post(':id/request-deactivation') @Roles('OWNER', 'ADMIN')
  requestDeactivation(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ReasonDto) { return this.customers.requestDeactivation(a, id, d.reason); }

  @Post(':id/deactivate') @Roles('OWNER')
  deactivate(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: OptReasonDto) { return this.customers.deactivate(a, id, d.reason ?? null); }

  @Post(':id/keep-active') @Roles('OWNER')
  keepActive(@CurrentActor() a: Actor, @Param('id') id: string) { return this.customers.keepActive(a, id); }

  @Post(':id/reactivate') @Roles('OWNER')
  reactivate(@CurrentActor() a: Actor, @Param('id') id: string) { return this.customers.reactivate(a, id); }

  @Get(':id/prices') @Roles('OWNER', 'ADMIN')
  prices(@Param('id') id: string) { return this.customers.priceHistory(id); }

  /** Only the owner changes a customer's prices (with an effective date and reason). */
  @Post(':id/prices') @Roles('OWNER')
  setPrices(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: PricesDto) { return this.customers.setPrices(a, id, d.effectiveFrom, d.prices, d.reason); }

  @Get(':id/discounts') @Roles('OWNER', 'ADMIN')
  discounts(@Param('id') id: string) { return this.customers.discounts(id); }

  /** Rupees off the branch's counter prices for this customer (owner, with an effective date and reason). */
  @Post(':id/discounts') @Roles('OWNER')
  setDiscounts(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: PricesDto) { return this.customers.setDiscounts(a, id, d.effectiveFrom, d.prices, d.reason); }

  @Get(':id/statement') @Roles('OWNER', 'ADMIN')
  statement(@CurrentActor() a: Actor, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) { return this.customers.statement(a, id, from, to); }

  /** Water bill and deposit in one table: each transaction is at most a charge row and a cash row. */
  @Get(':id/statement/combined') @Roles('OWNER', 'ADMIN')
  combinedStatement(@CurrentActor() a: Actor, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) { return this.statements.combined(a, id, from, to); }
}

/** Customer app: the signed-in customer's own data. */
@ApiTags('customer app') @ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private customers: CustomersService, private statements: StatementsService) {}

  @Get('account') @CustomerAllowed()
  account(@CurrentActor() a: Actor) { return this.customers.get(a, a.id); }

  @Get('statement') @CustomerAllowed()
  statement(@CurrentActor() a: Actor, @Query('from') from?: string, @Query('to') to?: string) { return this.customers.statement(a, a.id, from, to); }

  /** Water bill and deposit in one table (customer app, Statement → All). */
  @Get('statement/combined') @CustomerAllowed()
  combinedStatement(@CurrentActor() a: Actor, @Query('from') from?: string, @Query('to') to?: string) { return this.statements.combined(a, a.id, from, to); }
}
