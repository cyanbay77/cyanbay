import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Min, MinLength } from 'class-validator';
import { CurrentActor, CustomerAllowed, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { CustAppService } from './custapp.service';
import { StoreService } from '../store/store.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { NotifyService } from '../notify/notify.service';
import { MAX_PHOTO_BYTES, PhotosService } from '../photos/photos.service';
import { PhotoUrlInterceptor } from '../photos/photo-url.interceptor';

class DeviceDto { @IsString() token: string; @IsOptional() @IsString() platform?: string; }
class OrderDto { @IsString() itemId: string; @IsIn(['cash', 'points']) pay: 'cash' | 'points'; }
class ReasonDto { @IsOptional() @IsString() reason?: string; }
class NoticeDto { @IsIn(['jazz', 'bank']) method: 'jazz' | 'bank'; @IsInt() @Min(1) amount: number; @IsOptional() @IsString() reference?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) paidOn?: string; }
class ComplaintDto { @IsString() @MinLength(5) text: string; }
class NoteDto { @IsOptional() @IsString() note?: string; @IsOptional() @IsString() reply?: string; }
class ItemDto { @IsOptional() @IsString() @Matches(/^[A-Z0-9]{1,10}$/, { message: 'Use capital letters and numbers for the code, up to 10.' }) code?: string; @IsOptional() @IsString() name?: string; @IsOptional() @IsString() description?: string; @IsOptional() @IsIn(['both', 'cash', 'points']) pay?: string; @IsOptional() @IsInt() @Min(0) cashPrice?: number; @IsOptional() @IsInt() @Min(0) points?: number; @IsOptional() @IsBoolean() active?: boolean; @IsOptional() @IsInt() sortOrder?: number; }
class BannerDto { @IsOptional() @IsString() title?: string; @IsOptional() @IsString() message?: string; @IsOptional() @IsIn(['offer', 'price', 'notice']) type?: string; @IsOptional() @IsIn(['none', 'store', 'prices']) button?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string; @IsOptional() @IsArray() areaIds?: string[]; @IsOptional() @IsInt() sortOrder?: number; @IsOptional() @IsBoolean() active?: boolean; }
class RuleDto { @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string; @IsInt() @Min(0) per19: number; @IsOptional() @IsObject() points?: Record<string, number>; @IsOptional() @IsInt() @Min(0) signupPts?: number; @IsOptional() @IsInt() @Min(0) signupAfter?: number; }
class PointsDto { @IsInt() pts: number; @IsString() note: string; }

/** One picture in the form field "photo", kept in memory until PhotosService has checked it. */
const photoFile = () => UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } }));
const PHOTO_BODY = { schema: { type: 'object', properties: { photo: { type: 'string', format: 'binary' } } } };

/** The signed-in customer's app. */
@ApiTags('customer app') @ApiBearerAuth()
@Controller('me') @UseInterceptors(PhotoUrlInterceptor)
export class CustAppController {
  constructor(private app: CustAppService, private store: StoreService, private loyalty: LoyaltyService, private notify: NotifyService) {}
  @Get('home') @CustomerAllowed() home(@CurrentActor() a: Actor) { return this.app.home(a); }
  @Get('alerts') @CustomerAllowed() alerts(@CurrentActor() a: Actor) { return this.app.alerts(a); }
  @Post('alerts/read') @CustomerAllowed() read(@CurrentActor() a: Actor) { return this.app.markRead(a); }
  @Post('devices') @CustomerAllowed() device(@CurrentActor() a: Actor, @Body() d: DeviceDto) { return this.notify.registerDevice('customer', a.id, d.token, d.platform); }
  @Get('points') @CustomerAllowed() points(@CurrentActor() a: Actor) { return this.loyalty.history(a.id); }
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
@Controller() @UseInterceptors(PhotoUrlInterceptor)
export class CustAppAdminController {
  constructor(private app: CustAppService, private store: StoreService, private loyalty: LoyaltyService, private photos: PhotosService) {}
  @Get('store/items') @Roles('OWNER', 'ADMIN') items() { return this.store.items(true); }
  @Post('store/items') @Roles('OWNER') addItem(@CurrentActor() a: Actor, @Body() d: ItemDto) { return this.store.saveItem(a, null, d); }
  @Patch('store/items/:id') @Roles('OWNER') editItem(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ItemDto) { return this.store.saveItem(a, id, d); }
  @Delete('store/items/:id') @Roles('OWNER') async removeItem(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string) { const it = await this.store.removeItem(a, id); if (it.photoUrl) await this.photos.erase(it.photoUrl); return { id }; }
  @Post('store/items/:id/photo') @Roles('OWNER') @photoFile() @ApiConsumes('multipart/form-data') @ApiBody(PHOTO_BODY)
  itemPhoto(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() f?: { buffer: Buffer }) { return this.photos.set(a, 'shop-items', id, f); }
  @Delete('store/items/:id/photo') @Roles('OWNER') noItemPhoto(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.photos.remove(a, 'shop-items', id); }
  @Get('store/orders') @Roles('OWNER', 'ADMIN') orders(@Query('status') s?: string) { return this.store.list(s); }
  @Post('store/orders/:id/deliver') @Roles('OWNER', 'ADMIN') deliver(@CurrentActor() a: Actor, @Param('id') id: string) { return this.store.deliver(a, id); }
  @Post('store/orders/:id/cancel') @Roles('OWNER', 'ADMIN') cancel(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ReasonDto) { return this.store.cancel(a, id, d.reason); }
  @Get('banners') @Roles('OWNER', 'ADMIN') banners() { return this.app.allBanners(); }
  @Post('banners') @Roles('OWNER') addBanner(@CurrentActor() a: Actor, @Body() d: BannerDto) { return this.app.saveBanner(a, null, d); }
  @Patch('banners/:id') @Roles('OWNER') editBanner(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: BannerDto) { return this.app.saveBanner(a, id, d); }
  @Post('banners/:id/photo') @Roles('OWNER') @photoFile() @ApiConsumes('multipart/form-data') @ApiBody(PHOTO_BODY)
  bannerPhoto(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() f?: { buffer: Buffer }) { return this.photos.set(a, 'banners', id, f); }
  @Delete('banners/:id/photo') @Roles('OWNER') noBannerPhoto(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.photos.remove(a, 'banners', id); }
  @Get('payment-notices') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT') notices(@Query('status') s?: string) { return this.app.notices(s); }
  @Post('payment-notices/:id/confirm') @Roles('OWNER', 'ACCOUNTANT') confirm(@CurrentActor() a: Actor, @Param('id') id: string) { return this.app.confirmNotice(a, id); }
  @Post('payment-notices/:id/not-received') @Roles('OWNER', 'ACCOUNTANT') reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: NoteDto) { return this.app.rejectNotice(a, id, d.note); }
  @Get('complaints') @Roles('OWNER', 'ADMIN') complaints(@Query('status') s?: string) { return this.app.complaints(s); }
  @Post('complaints/:id/close') @Roles('OWNER', 'ADMIN') close(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: NoteDto) { return this.app.closeComplaint(a, id, d.reply); }
  @Get('loyalty/rules') @Roles('OWNER', 'ADMIN') rules() { return this.loyalty.rules(); }
  @Post('loyalty/rules') @Roles('OWNER') setRule(@CurrentActor() a: Actor, @Body() d: RuleDto) { return this.loyalty.setRule(a, d); }
  @Delete('loyalty/rules/:id') @Roles('OWNER') removeRule(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.loyalty.removeRule(a, id); }
  @Get('customers/:id/points') @Roles('OWNER', 'ADMIN') points(@Param('id') id: string) { return this.loyalty.history(id); }
  @Post('customers/:id/points') @Roles('OWNER') adjust(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: PointsDto) { return this.loyalty.adjust(a, id, d.pts, d.note); }
}
