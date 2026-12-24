import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, Max, Min, MinLength } from 'class-validator';
import { ProductKind } from '../generated/prisma/enums';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from '../ledger/accounts.service';
import { PricingService } from './pricing.service';

class BranchDto {
  @IsOptional() @IsString() @Matches(/^[A-Z0-9]{1,8}$/) id?: string;
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsBoolean() hasMeter?: boolean;
  @IsOptional() @IsInt() @Min(0) meterStart?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) meterLossPct?: number;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) openedOn?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
class AreaDto {
  @IsOptional() @IsString() @Matches(/^[A-Z0-9]{1,8}$/) id?: string;
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() riderId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) deliveryDays?: number[];
  @IsOptional() @IsBoolean() active?: boolean;
}
class ProductDto {
  @IsOptional() @IsString() @Matches(/^[A-Z0-9]{1,10}$/) id?: string;
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsEnum(ProductKind) kind?: ProductKind;
  @IsOptional() @IsNumber() litres?: number | null;
  @IsOptional() @IsString() revenueAccountCode?: string | null;
  @IsOptional() @IsBoolean() trackStock?: boolean;
  @IsOptional() @IsBoolean() countAtClose?: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}
class PriceSetDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string;
  @IsObject() prices: Record<string, number>;
}

/** Where a new product's sales are counted unless told otherwise. */
const INCOME: Partial<Record<ProductKind, string>> = { BOTTLE: 'rev:bottles', OPEN_WATER: 'rev:open', GOODS: 'rev:goods', SERVICE: 'rev:other' };

/** Branches, service areas, products and prices. The owner changes them; the admin reads (no Master branch). */
@ApiTags('setup') @ApiBearerAuth()
@Controller('setup')
export class SetupController {
  constructor(private prisma: PrismaService, private audit: AuditService, private pricing: PricingService, private accounts: AccountsService) {}

  // ---------------------------------------------------------------- branches
  @Get('branches') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER')
  async branches(@CurrentActor() a: Actor) {
    const all = await this.prisma.branch.findMany({ orderBy: { id: 'asc' } });
    return all.filter((b) => a.role === 'OWNER' || !b.isMaster);
  }

  @Post('branches') @Roles('OWNER')
  async addBranch(@CurrentActor() a: Actor, @Body() d: BranchDto) {
    if (!d.id || !d.name) throw new BadRequestException('Enter the branch code and name.');
    const b = await this.prisma.$transaction(async (db) => {
      const b = await db.branch.create({ data: { id: d.id!, name: d.name!, hasMeter: d.hasMeter ?? true, meterStart: d.meterStart ?? 0, meterLossPct: d.meterLossPct ?? 2, openedOn: d.openedOn ? toDbDate(d.openedOn) : toDbDate(todayPk()) } });
      await this.audit.log(a, 'Branch added', `${b.id} · ${b.name}`, null, {}, db);
      return b;
    });
    return b;
  }

  @Patch('branches/:id') @Roles('OWNER')
  async editBranch(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: BranchDto) {
    const b = await this.prisma.branch.update({ where: { id }, data: { name: d.name, hasMeter: d.hasMeter, meterStart: d.meterStart, meterLossPct: d.meterLossPct, openedOn: d.openedOn ? toDbDate(d.openedOn) : undefined, active: d.active } });
    await this.audit.log(a, 'Branch changed', `${b.id} · ${b.name}`, null, d as any);
    return b;
  }

  // ---------------------------------------------------------------- service areas
  @Get('areas') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER')
  async areas(@CurrentActor() a: Actor) {
    const all = await this.prisma.serviceArea.findMany({ orderBy: { id: 'asc' }, include: { branch: true, rider: { select: { id: true, name: true } } } });
    return all.filter((x) => a.role === 'OWNER' || !x.branch.isMaster).map((x) => ({ id: x.id, name: x.name, branchId: x.branchId, branchName: x.branch.name, rider: x.rider, deliveryDays: x.deliveryDays, active: x.active }));
  }

  @Post('areas') @Roles('OWNER')
  async addArea(@CurrentActor() a: Actor, @Body() d: AreaDto) {
    if (!d.id || !d.name || !d.branchId) throw new BadRequestException('Enter the area code, name and branch.');
    await this.checkRider(d.riderId);
    const x = await this.prisma.serviceArea.create({ data: { id: d.id, name: d.name, branchId: d.branchId, riderId: d.riderId ?? null, deliveryDays: d.deliveryDays ?? [] } });
    await this.audit.log(a, 'Service area added', `${x.id} · ${x.name}`);
    return x;
  }

  @Patch('areas/:id') @Roles('OWNER')
  async editArea(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: AreaDto) {
    await this.checkRider(d.riderId);
    const x = await this.prisma.serviceArea.update({ where: { id }, data: { name: d.name, branchId: d.branchId, riderId: d.riderId === undefined ? undefined : d.riderId, deliveryDays: d.deliveryDays, active: d.active } });
    await this.audit.log(a, 'Service area changed', `${x.id} · ${x.name}`, null, d as any);
    return x;
  }

  private async checkRider(riderId?: string | null) {
    if (!riderId) return;
    const r = await this.prisma.user.findUnique({ where: { id: riderId } });
    if (!r || r.role !== 'RIDER' || !r.active) throw new BadRequestException('Pick an active rider.');
  }

  // ---------------------------------------------------------------- products
  @Get('products') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER')
  products() { return this.prisma.product.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }); }

  @Post('products') @Roles('OWNER')
  async addProduct(@CurrentActor() a: Actor, @Body() d: ProductDto) {
    if (!d.id || !d.name || !d.kind) throw new BadRequestException('Enter the product code, name and kind.');
    if (await this.prisma.product.findUnique({ where: { id: d.id } })) throw new BadRequestException(`There is already a product with the code ${d.id}.`);
    d.revenueAccountCode ??= INCOME[d.kind] ?? null;
    if (d.revenueAccountCode) await this.accounts.byCode(d.revenueAccountCode);
    const p = await this.prisma.product.create({ data: { id: d.id, name: d.name, kind: d.kind, litres: d.litres ?? null, revenueAccountCode: d.revenueAccountCode ?? null, trackStock: d.trackStock ?? false, countAtClose: d.countAtClose ?? false, sortOrder: d.sortOrder ?? 0 } });
    await this.audit.log(a, 'Product added', `${p.id} · ${p.name}`);
    return p;
  }

  @Patch('products/:id') @Roles('OWNER')
  async editProduct(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: ProductDto) {
    if (d.revenueAccountCode) await this.accounts.byCode(d.revenueAccountCode);
    const p = await this.prisma.product.update({ where: { id }, data: { name: d.name, litres: d.litres, revenueAccountCode: d.revenueAccountCode, trackStock: d.trackStock, countAtClose: d.countAtClose, sortOrder: d.sortOrder, active: d.active } });
    await this.audit.log(a, 'Product changed', `${p.id} · ${p.name}`, null, d as any);
    return p;
  }

  // ---------------------------------------------------------------- prices (owner only changes them)
  @Get('areas/:id/prices') @Roles('OWNER', 'ADMIN')
  async areaPrices(@CurrentActor() a: Actor, @Param('id') id: string, @Query('date') date?: string) {
    const area = await this.prisma.serviceArea.findUnique({ where: { id }, include: { branch: true } });
    if (!area || (area.branch.isMaster && a.role !== 'OWNER')) throw new NotFoundException('Area not found.');
    return { date: date || todayPk(), prices: await this.pricing.areaPrices(id, date || todayPk()), history: this.pricing.history(await this.prisma.areaPrice.findMany({ where: { areaId: id } })) };
  }

  @Post('areas/:id/prices') @Roles('OWNER')
  async setAreaPrices(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: PriceSetDto) {
    await this.prisma.serviceArea.findUniqueOrThrow({ where: { id } });
    await this.pricing.checkSet(d.effectiveFrom, d.prices);
    await this.prisma.$transaction(async (db) => {
      for (const [productId, price] of Object.entries(d.prices)) {
        await db.areaPrice.upsert({ where: { areaId_productId_effectiveFrom: { areaId: id, productId, effectiveFrom: toDbDate(d.effectiveFrom) } }, update: { price, setById: a.id }, create: { areaId: id, productId, price, effectiveFrom: toDbDate(d.effectiveFrom), setById: a.id } });
      }
      await this.audit.log(a, 'Service area prices set', `${id} from ${d.effectiveFrom}`, null, d.prices, db);
    });
    return this.areaPrices(a, id, d.effectiveFrom);
  }

  @Get('branches/:id/prices') @Roles('OWNER', 'ADMIN', 'BRANCH_REP')
  async branchPrices(@CurrentActor() a: Actor, @Param('id') id: string, @Query('date') date?: string) {
    const b = await this.prisma.branch.findUnique({ where: { id } });
    if (!b || (b.isMaster && a.role !== 'OWNER')) throw new NotFoundException('Branch not found.');
    if (a.role === 'BRANCH_REP' && a.branchId !== id) throw new ForbiddenException('Only your own branch.');
    return { date: date || todayPk(), prices: await this.pricing.branchPrices(id, date || todayPk()), history: this.pricing.history(await this.prisma.branchPrice.findMany({ where: { branchId: id } })) };
  }

  @Post('branches/:id/prices') @Roles('OWNER')
  async setBranchPrices(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: PriceSetDto) {
    await this.prisma.branch.findUniqueOrThrow({ where: { id } });
    await this.pricing.checkSet(d.effectiveFrom, d.prices);
    await this.prisma.$transaction(async (db) => {
      for (const [productId, price] of Object.entries(d.prices)) {
        await db.branchPrice.upsert({ where: { branchId_productId_effectiveFrom: { branchId: id, productId, effectiveFrom: toDbDate(d.effectiveFrom) } }, update: { price, setById: a.id }, create: { branchId: id, productId, price, effectiveFrom: toDbDate(d.effectiveFrom), setById: a.id } });
      }
      await this.audit.log(a, 'Branch counter prices set', `${id} from ${d.effectiveFrom}`, null, d.prices, db);
    });
    return this.branchPrices(a, id, d.effectiveFrom);
  }
}
