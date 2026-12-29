import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, Min, MinLength, ValidateNested } from 'class-validator';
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
class VisitDto { @IsString() customerId: string; @IsIn(['not-home', 'not-needed', 'credit-limit', 'other']) code: string; @IsOptional() @IsString() reason?: string; @IsOptional() @IsString() offDayBookingId?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string; }
class AllocateDto { @IsString() customerId: string; }
class LocationDto {
  @IsIn(['ON', 'BLOCKED', 'UNAVAILABLE', 'OFF']) status: 'ON' | 'BLOCKED' | 'UNAVAILABLE' | 'OFF';
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsNumber() @Min(0) accuracy?: number;
}
class CorrectDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items: ItemDto[];
  @IsInt() @Min(0) empties19: number;
  @IsInt() @Min(0) cash: number;
  @IsOptional() @IsInt() @Min(0) depositPart?: number;
  @IsString() @MinLength(5) reason: string;
}

@ApiTags('deliveries') @ApiBearerAuth()
@Controller()
export class DeliveriesController {
  constructor(private deliveries: DeliveriesService) {}

  /** Today's stops: pending first, then delivered in delivery-time order. Owner/admin can pass riderId. */
  @Get('rider/route') @Roles('RIDER', 'ADMIN', 'OWNER')
  route(@CurrentActor() a: Actor, @Query('date') date?: string, @Query('riderId') riderId?: string) { return this.deliveries.route(a, date, riderId); }

  /** The rider's phone reports where he is while signed in, so the owner and admin can follow him on the map. */
  @Post('rider/location') @Roles('RIDER')
  location(@CurrentActor() a: Actor, @Body() d: LocationDto) { return this.deliveries.setLocation(a, d); }

  @Get('rider/summary') @Roles('RIDER', 'ADMIN', 'OWNER')
  summary(@CurrentActor() a: Actor) { return this.deliveries.summary(a); }

  /** QR scan: the customer number printed in the QR code. */
  @Get('customers/by-number/:number') @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER')
  byNumber(@Param('number') n: string) { return this.deliveries.byNumber(n); }

  /** Delivery, payment, empties or any mix. Send clientId so a resend from the phone is ignored. */
  @Post('deliveries') @Roles('RIDER', 'ADMIN', 'OWNER')
  record(@CurrentActor() a: Actor, @Body() d: EntryDto) { return this.deliveries.record(a, d); }

  /** Correcting a rider's delivery or payment until the admin closes that day. The reason and the old version are kept. */
  @Get('deliveries/:id/correction') @Roles('ADMIN', 'OWNER')
  correctionForm(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.deliveries.correctionForm(a, id); }

  @Patch('deliveries/:id') @Roles('ADMIN', 'OWNER')
  correct(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() d: CorrectDto) { return this.deliveries.correct(a, id, d); }

  @Post('visits') @Roles('RIDER', 'ADMIN', 'OWNER')
  visit(@CurrentActor() a: Actor, @Body() d: VisitDto) { return this.deliveries.recordVisit(a, d); }

  @Get('noqr') @Roles('ADMIN', 'OWNER')
  unallocated() { return this.deliveries.unallocated(); }

  @Post('noqr/:id/allocate') @Roles('ADMIN', 'OWNER')
  allocate(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: AllocateDto) { return this.deliveries.allocateNoQr(a, id, d.customerId); }
}
