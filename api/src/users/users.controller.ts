import { BadRequestException, ConflictException, Body, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { randomInt } from 'crypto';
import { Role } from '../generated/prisma/enums';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { lockFor, money } from '../common/lock';
import { normalizePhone } from '../common/phone';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from '../ledger/accounts.service';
import { AuthService } from '../auth/auth.service';

class CreateUserDto {
  @IsString() @MinLength(2) name: string;
  @IsString() phone: string;
  @IsEnum(Role) role: Role;
  @IsOptional() @IsString() branchId?: string;
}
class UpdateUserDto {
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsString() branchId?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

const view = (u: any) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, branchId: u.branchId, active: u.active, mustSetPassword: u.mustSetPassword, hasSignOutCode: !!u.signOutCode, createdAt: u.createdAt });

const newCode = () => String(randomInt(1000, 10000));

/** Staff accounts. Only the owner manages them; the admin can read the list. */
@ApiTags('users') @ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private prisma: PrismaService, private audit: AuditService, private accounts: AccountsService, private auth: AuthService) {}

  @Get() @Roles('OWNER', 'ADMIN')
  async list() {
    const all = await this.prisma.user.findMany({ orderBy: [{ role: 'asc' }, { name: 'asc' }], include: { branch: true } });
    return all.map(view);
  }

  @Post() @Roles('OWNER')
  async create(@CurrentActor() a: Actor, @Body() d: CreateUserDto) {
    const phone = normalizePhone(d.phone);
    if (d.role === 'BRANCH_REP' && !d.branchId) throw new BadRequestException('Pick the branch for a branch rep.');
    if (d.branchId && !(await this.prisma.branch.findUnique({ where: { id: d.branchId } }))) throw new BadRequestException('Unknown branch.');
    const u = await this.prisma.$transaction(async (db) => {
      const u = await db.user.create({ data: { name: d.name.trim(), phone, role: d.role, branchId: d.branchId ?? null, mustSetPassword: true, signOutCode: d.role === 'RIDER' ? newCode() : null } });
      if (d.role !== 'ACCOUNTANT') await this.accounts.ensureCashAccount(u, db); // the accountant holds no cash
      await this.audit.log(a, 'User added', `${u.name} · ${u.role} · ${u.phone}`, null, {}, db);
      return u;
    });
    await this.auth.requestOtp('staff', phone, 'first-login').catch(() => undefined);
    return { ...view(u), message: `${u.name} added. An SMS code was sent to ${u.phone} to set the password.` };
  }

  @Patch(':id') @Roles('OWNER')
  async update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: UpdateUserDto) {
    const { before, u, moved, shifted } = await this.prisma.$transaction(async (db) => {
      await lockFor(db, 'cash:' + id);
      const before = await db.user.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('User not found.');
      if (before.id === a.id && (d.active === false || (d.role && d.role !== 'OWNER'))) throw new BadRequestException('You cannot deactivate yourself or remove your own owner role.');
      const phone = d.phone == null ? before.phone : normalizePhone(d.phone), moved = phone !== before.phone;
      if (moved && (await db.user.findUnique({ where: { phone } }))) throw new ConflictException('This mobile number is already registered.');
      const role = d.role ?? before.role, branchId = d.branchId === undefined ? before.branchId : d.branchId || null;
      const newRole = role !== before.role, shifted = newRole || branchId !== before.branchId;
      if (shifted) {
        if (role === 'BRANCH_REP' && !branchId) throw new BadRequestException('Pick the branch for a branch rep.');
        if (branchId && !(await db.branch.findUnique({ where: { id: branchId } }))) throw new BadRequestException('Unknown branch.');
        const sum = await db.transactionLine.aggregate({ where: { account: { code: 'cash:' + id } }, _sum: { debit: true, credit: true } });
        const cash = (sum._sum.debit ?? 0) - (sum._sum.credit ?? 0);
        if (cash) throw new BadRequestException(`${before.name} holds ${money(cash)} in cash. Settle it before changing the role or branch.`);
        if (await db.handover.count({ where: { status: 'OPEN', OR: [{ fromUserId: id }, { toUserId: id }] } })) throw new BadRequestException(`${before.name} has an open handover. Settle it before changing the role or branch.`);
        if (newRole && before.role === 'RIDER') {
          const areas = await db.serviceArea.findMany({ where: { riderId: id }, select: { name: true } });
          if (areas.length) throw new BadRequestException(`${before.name} still delivers in ${areas.map((x) => x.name).join(', ')}. Give those areas another rider first.`);
        }
      }
      const u = await db.user.update({ where: { id }, data: { name: d.name?.trim(), phone, role, branchId, active: d.active ?? undefined, signOutCode: newRole ? (role === 'RIDER' ? newCode() : null) : undefined } });
      if (u.role !== 'ACCOUNTANT') await this.accounts.ensureCashAccount(u, db);
      else await db.account.updateMany({ where: { code: 'cash:' + id }, data: { name: 'Cash with ' + u.name, branchId } });
      if (moved) await this.auth.dropCodes('staff', before.phone, db);
      await this.audit.log(a, d.active === false ? 'User deactivated' : 'User changed', `${u.name} · ${u.role}`, null, { before: view(before), after: view(u) }, db);
      return { before, u, moved, shifted };
    });
    if (d.active === false || moved || shifted) await this.auth.revokeAll('staff', before.id);
    if (moved && u.active && u.mustSetPassword) await this.auth.requestOtp('staff', u.phone, 'first-login').catch(() => undefined);
    return view(u);
  }

  /** New sign-out code for a rider (used when a phone is lost and the shift must be ended). */
  @Post(':id/sign-out-code') @Roles('OWNER', 'ADMIN')
  async newCode(@CurrentActor() a: Actor, @Param('id') id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { branch: true } });
    if (!u || u.role !== 'RIDER' || (a.role !== 'OWNER' && u.branch?.isMaster)) throw new NotFoundException('Rider not found.');
    const code = newCode();
    await this.prisma.user.update({ where: { id }, data: { signOutCode: code } });
    await this.auth.revokeAll('staff', id);
    await this.audit.log(a, 'Rider signed out and new code issued', u.name);
    return { signOutCode: code };
  }
}
