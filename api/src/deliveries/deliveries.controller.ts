import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { DeliveriesService } from './deliveries.service';

class ItemDto { @IsString() productId: string; @IsInt() @Min(0) qty: number; }
class PinDto { @IsNumber() lat: number; @IsNumber() lng: number; }
class NoQrDto { @IsOptional() @IsString() name?: string; @IsOptional() @IsString() phone?: string; }
class EntryDto {
  @IsOptional() @IsString() clientId?: string;
  @IsOptional() @IsString() customerId?: string;
  @IsOptional() @ValidateNested() @Type(() => NoQrDto) noqr?: NoQrDto;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items?: ItemDto[];
  @IsOptional() @IsInt() @Min(0) empties19?: number;
  @IsOptional() @IsInt() @Min(0) cash?: number;
  @IsOptional() @IsString() offDayBookingId?: string;
  @IsOptional() @ValidateNested() @Type(() => PinDto) pin?: PinDto;
}
class VisitDto { @IsString() customerId: string; @IsIn(['not-home', 'not-needed', 'credit-limit', 'other']) code: string; @IsOptional() @IsString() reason?: string; @IsOptional() @IsString() offDayBookingId?: string; }
class AllocateDto { @IsString() customerId: string; }

@ApiTags('deliveries') @ApiBearerAuth()
@Controller()
export class DeliveriesController {
  constructor(private deliveries: DeliveriesService) {}

  /** Today's stops: pending first, then delivered in delivery-time order. Owner/admin can pass riderId. */
  @Get('rider/route') @Roles('RIDER', 'ADMIN', 'OWNER')
  route(@CurrentActor() a: Actor, @Query('date') date?: string, @Query('riderId') riderId?: string) { return this.deliveries.route(a, date, riderId); }

  @Get('rider/summary') @Roles('RIDER', 'ADMIN', 'OWNER')
  summary(@CurrentActor() a: Actor) { return this.deliveries.summary(a); }

  /** QR scan: the customer number printed in the QR code. */
  @Get('customers/by-number/:number') @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER')
  byNumber(@Param('number') n: string) { return this.deliveries.byNumber(n); }

  /** Delivery, payment, empties or any mix. Send clientId so a resend from the phone is ignored. */
  @Post('deliveries') @Roles('RIDER', 'ADMIN', 'OWNER')
  record(@CurrentActor() a: Actor, @Body() d: EntryDto) { return this.deliveries.record(a, d); }

  @Post('visits') @Roles('RIDER', 'ADMIN', 'OWNER')
  visit(@CurrentActor() a: Actor, @Body() d: VisitDto) { return this.deliveries.recordVisit(a, d); }

  @Get('noqr') @Roles('ADMIN', 'OWNER')
  unallocated() { return this.deliveries.unallocated(); }

  @Post('noqr/:id/allocate') @Roles('ADMIN', 'OWNER')
  allocate(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: AllocateDto) { return this.deliveries.allocateNoQr(a, id, d.customerId); }
}
