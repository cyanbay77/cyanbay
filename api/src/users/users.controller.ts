import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { randomInt } from 'crypto';
import { Role } from '../generated/prisma/enums';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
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
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsString() branchId?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

const view = (u: any) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, branchId: u.branchId, active: u.active, mustSetPassword: u.mustSetPassword, hasSignOutCode: !!u.signOutCode, createdAt: u.createdAt });

/** Staff accounts. Only the owner manages them; the admin can read the list (no owner, no Master branch staff). */
@ApiTags('users') @ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private prisma: PrismaService, private audit: AuditService, private accounts: AccountsService, private auth: AuthService) {}

  @Get() @Roles('OWNER', 'ADMIN')
  async list(@CurrentActor() a: Actor) {
    const all = await this.prisma.user.findMany({ orderBy: [{ role: 'asc' }, { name: 'asc' }], include: { branch: true } });
    return all.filter((u) => a.role === 'OWNER' || (u.role !== 'OWNER' && !u.branch?.isMaster)).map(view);
  }

  @Post() @Roles('OWNER')
  async create(@CurrentActor() a: Actor, @Body() d: CreateUserDto) {
    const phone = normalizePhone(d.phone);
    if (d.role === 'BRANCH_REP' && !d.branchId) throw new BadRequestException('Pick the branch for a branch rep.');
    if (d.branchId && !(await this.prisma.branch.findUnique({ where: { id: d.branchId } }))) throw new BadRequestException('Unknown branch.');
    const u = await this.prisma.$transaction(async (db) => {
      const u = await db.user.create({ data: { name: d.name.trim(), phone, role: d.role, branchId: d.branchId ?? null, mustSetPassword: true, signOutCode: d.role === 'RIDER' ? String(randomInt(1000, 10000)) : null } });
      if (d.role !== 'ACCOUNTANT') await this.accounts.ensureCashAccount(u, db); // the accountant holds no cash
      await this.audit.log(a, 'User added', `${u.name} · ${u.role} · ${u.phone}`, null, {}, db);
      return u;
    });
    await this.auth.requestOtp('staff', phone, 'first-login').catch(() => undefined);
    return { ...view(u), message: `${u.name} added. An SMS code was sent to ${u.phone} to set the password.` };
  }

  @Patch(':id') @Roles('OWNER')
  async update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: UpdateUserDto) {
    const before = await this.prisma.user.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('User not found.');
    if (before.id === a.id && (d.active === false || (d.role && d.role !== 'OWNER'))) throw new BadRequestException('You cannot deactivate yourself or remove your own owner role.');
    const u = await this.prisma.user.update({ where: { id }, data: { name: d.name?.trim(), role: d.role, branchId: d.branchId === undefined ? undefined : d.branchId, active: d.active } });
    if (d.active === false) await this.auth.revokeAll('staff', id);
    if (u.role !== 'ACCOUNTANT') await this.accounts.ensureCashAccount(u);
    await this.audit.log(a, d.active === false ? 'User deactivated' : 'User changed', `${u.name} · ${u.role}`, null, { before: view(before), after: view(u) });
    return view(u);
  }

  /** New sign-out code for a rider (used when a phone is lost and the shift must be ended). */
  @Post(':id/sign-out-code') @Roles('OWNER', 'ADMIN')
  async newCode(@CurrentActor() a: Actor, @Param('id') id: string) {
    const u = await this.prisma.user.findUnique({ where: { id } });
    if (!u || u.role !== 'RIDER') throw new NotFoundException('Rider not found.');
    const code = String(randomInt(1000, 10000));
    await this.prisma.user.update({ where: { id }, data: { signOutCode: code } });
    await this.auth.revokeAll('staff', id);
    await this.audit.log(a, 'Rider signed out and new code issued', u.name);
    return { signOutCode: code };
  }
}
