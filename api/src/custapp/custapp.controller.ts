import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Min, MinLength } from 'class-validator';
import { CurrentActor, CustomerAllowed, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { CustAppService } from './custapp.service';
import { StoreService } from '../store/store.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { NotifyService } from '../notify/notify.service';

class DeviceDto { @IsString() token: string; @IsOptional() @IsString() platform?: string; }
class OrderDto { @IsString() itemId: string; @IsIn(['cash', 'points']) pay: 'cash' | 'points'; }
class ReasonDto { @IsOptional() @IsString() reason?: string; }
class NoticeDto { @IsIn(['jazz', 'bank']) method: 'jazz' | 'bank'; @IsInt() @Min(1) amount: number; @IsOptional() @IsString() reference?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) paidOn?: string; }
class ComplaintDto { @IsString() @MinLength(5) text: string; }
class NoteDto { @IsOptional() @IsString() note?: string; @IsOptional() @IsString() reply?: string; }
class ItemDto { @IsOptional() @IsString() name?: string; @IsOptional() @IsString() description?: string; @IsOptional() @IsString() photoUrl?: string; @IsOptional() @IsIn(['both', 'cash', 'points']) pay?: string; @IsOptional() @IsInt() @Min(0) cashPrice?: number; @IsOptional() @IsInt() @Min(0) points?: number; @IsOptional() @IsBoolean() active?: boolean; @IsOptional() @IsInt() sortOrder?: number; }
class BannerDto { @IsOptional() @IsString() title?: string; @IsOptional() @IsString() message?: string; @IsOptional() @IsIn(['offer', 'price', 'notice']) type?: string; @IsOptional() @IsIn(['none', 'store', 'prices']) button?: string; @IsOptional() @IsString() photoUrl?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string; @IsOptional() @IsArray() areaIds?: string[]; @IsOptional() @IsInt() sortOrder?: number; @IsOptional() @IsBoolean() active?: boolean; }
class RateDto { @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string; @IsInt() @Min(0) per19: number; }
class PointsDto { @IsInt() pts: number; @IsString() note: string; }

/** The signed-in customer's app. */
@ApiTags('customer app') @ApiBearerAuth()
@Controller('me')
export class CustAppController {
  constructor(private app: CustAppService, private store: StoreService, private loyalty: LoyaltyService, private notify: NotifyService) {}
  @Get('home') @CustomerAllowed() home(@CurrentActor() a: Actor) { return this.app.home(a); }
  @Get('alerts') @CustomerAllowed() alerts(@CurrentActor() a: Actor) { return this.app.alerts(a); }
  @Post('alerts/read') @CustomerAllowed() read(@CurrentActor() a: Actor) { return this.app.markRead(a); }
  @Post('devices') @CustomerAllowed() device(@CurrentActor() a: Actor, @Body() d: DeviceDto) { return this.notify.registerDevice('customer', a.id, d.token, d.platform); }
  @Get('points') @CustomerAllowed() points(@CurrentActor() a: Actor) { return this.loyalty.walk(a.id); }
  @Get('store/items') @CustomerAllowed() items() { return this.store.items(); }
  @Post('store/orders') @CustomerAllowed() order(@CurrentActor() a: Actor, @Body() d: OrderDto) { return this.store.order(a, d.itemId, d.pay); }
  @Get('store/orders') @CustomerAllowed() orders(@CurrentActor() a: Actor) { return this.store.mine(a); }
  @Post('store/orders/:id/cancel') @CustomerAllowed() cancel(@CurrentActor() a: Actor, @Param('id') id: string) { return this.store.cancel(a, id); }
  @Post('payment-notices') @CustomerAllowed() notice(@CurrentActor() a: Actor, @Body() d: NoticeDto) { return this.app.addNotice(a, d); }
  @Get('payment-notices') @CustomerAllowed() myNotices(@CurrentActor() a: Actor) { return this.app.myNotices(a); }
  @Post('complaints') @CustomerAllowed() complain(@CurrentActor() a: Actor, @Body() d: ComplaintDto) { return this.app.complain(a, d.text); }
  @Get('complaints') @CustomerAllowed() myComplaints(@CurrentActor() a: Actor) { return this.app.myComplaints(a); }
}

/** Back office for the customer app: store, banners, payment notices, complaints, loyalty. */
@ApiTags('customer app (back office)') @ApiBearerAuth()
@Controller()
export class CustAppAdminController {
  constructor(private app: CustAppService, private store: StoreService, private loyalty: LoyaltyService) {}
  @Get('store/items') @Roles('OWNER', 'ADMIN') items() { return this.store.items(true); }
  @Post('store/items') @Roles('OWNER') addItem(@CurrentActor() a: Actor, @Body() d: ItemDto) { return this.store.saveItem(a, null, d); }
  @Patch('store/items/:id') @Roles('OWNER') editItem(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ItemDto) { return this.store.saveItem(a, id, d); }
  @Get('store/orders') @Roles('OWNER', 'ADMIN') orders(@Query('status') s?: string) { return this.store.list(s); }
  @Post('store/orders/:id/deliver') @Roles('OWNER', 'ADMIN') deliver(@CurrentActor() a: Actor, @Param('id') id: string) { return this.store.deliver(a, id); }
  @Post('store/orders/:id/cancel') @Roles('OWNER', 'ADMIN') cancel(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ReasonDto) { return this.store.cancel(a, id, d.reason); }
  @Get('banners') @Roles('OWNER', 'ADMIN') banners() { return this.app.allBanners(); }
  @Post('banners') @Roles('OWNER') addBanner(@CurrentActor() a: Actor, @Body() d: BannerDto) { return this.app.saveBanner(a, null, d); }
  @Patch('banners/:id') @Roles('OWNER') editBanner(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: BannerDto) { return this.app.saveBanner(a, id, d); }
  @Get('payment-notices') @Roles('OWNER', 'ACCOUNTANT') notices(@Query('status') s?: string) { return this.app.notices(s); }
  @Post('payment-notices/:id/confirm') @Roles('OWNER', 'ACCOUNTANT') confirm(@CurrentActor() a: Actor, @Param('id') id: string) { return this.app.confirmNotice(a, id); }
  @Post('payment-notices/:id/not-received') @Roles('OWNER', 'ACCOUNTANT') reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: NoteDto) { return this.app.rejectNotice(a, id, d.note); }
  @Get('complaints') @Roles('OWNER', 'ADMIN') complaints(@Query('status') s?: string) { return this.app.complaints(s); }
  @Post('complaints/:id/close') @Roles('OWNER', 'ADMIN') close(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: NoteDto) { return this.app.closeComplaint(a, id, d.reply); }
  @Get('loyalty/rules') @Roles('OWNER', 'ADMIN') rules() { return this.loyalty.rules(); }
  @Post('loyalty/rules') @Roles('OWNER') setRate(@CurrentActor() a: Actor, @Body() d: RateDto) { return this.loyalty.setRate(a, d.effectiveFrom, d.per19); }
  @Get('customers/:id/points') @Roles('OWNER', 'ADMIN') points(@Param('id') id: string) { return this.loyalty.walk(id); }
  @Post('customers/:id/points') @Roles('OWNER') adjust(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: PointsDto) { return this.loyalty.adjust(a, id, d.pts, d.note); }
}
