import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, createHmac, randomBytes, randomInt } from 'crypto';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor, SubjectKind } from '../common/auth.types';
import { normalizePhone } from '../common/phone';
import { SmsService } from '../sms/sms.service';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from '../ledger/accounts.service';

const ACCESS_TTL = '15m';
const REFRESH_DAYS = 30;
const REPEAT_MINUTES = 5; // a used refresh token still works this long, for a phone that never got the reply
const OTP_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_15MIN = 3;
const TEMP_PASSWORD_DAYS = 7;
const TEMP_PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i: it is read out or typed from a message
export const HELPLINE = '03-111-128-128';
export const REJECTED_MSG = `This sign-up was not approved. Please call Cyan Bay on ${HELPLINE}.`;

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private sms: SmsService, private audit: AuditService, private accounts: AccountsService) {}

  private sha(s: string) { return createHash('sha256').update(s).digest('hex'); }
  private otpHash(phone: string, code: string) { return createHmac('sha256', process.env.OTP_SECRET || 'dev-otp-secret').update(phone + ':' + code).digest('hex'); }

  checkPassword(pw: string) {
    if (typeof pw !== 'string' || pw.length < 6) throw new BadRequestException('Use at least 6 characters for the password.');
  }

  private async issue(kind: SubjectKind, id: string, extra: object) {
    const accessToken = await this.jwt.signAsync({ sub: id, kind, ...extra }, { expiresIn: ACCESS_TTL });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({ data: { subjectType: kind, subjectId: id, tokenHash: this.sha(refreshToken), expiresAt: new Date(Date.now() + REFRESH_DAYS * 864e5) } });
    return { accessToken, refreshToken, expiresIn: 900 };
  }

  // ------------------------------------------------------------ staff
  async staffLogin(phoneRaw: string, password: string) {
    const phone = normalizePhone(phoneRaw);
    const u = await this.prisma.user.findUnique({ where: { phone } });
    if (!u || !u.active) throw new UnauthorizedException('Wrong mobile number or password.');
    if (!u.passwordHash || u.mustSetPassword) throw new ForbiddenException({ statusCode: 403, error: 'SET_PASSWORD', message: 'First sign-in: ask for an SMS code to set your password.' });
    if (!(await argon2.verify(u.passwordHash, password || ''))) throw new UnauthorizedException('Wrong mobile number or password.');
    return { ...(await this.issue('staff', u.id, { role: u.role })), user: { id: u.id, name: u.name, role: u.role, branchId: u.branchId } };
  }

  // ------------------------------------------------------------ customers
  async customerLogin(phoneRaw: string, password: string) {
    const phone = normalizePhone(phoneRaw);
    const c = await this.prisma.customer.findUnique({ where: { phone } });
    if (!c) throw new UnauthorizedException('Wrong mobile number or password.');
    if (c.status === 'REJECTED') throw new ForbiddenException(REJECTED_MSG);
    if (!c.passwordHash || (c.mustSetPassword && !c.tempPasswordUntil)) throw new ForbiddenException({ statusCode: 403, error: 'SET_PASSWORD', message: 'First sign-in: ask for an SMS code to set your password.' });
    if (!(await argon2.verify(c.passwordHash, password || ''))) throw new UnauthorizedException('Wrong mobile number or password.');
    if (c.mustSetPassword && c.tempPasswordUntil) {
      this.checkTemporary(c.tempPasswordUntil);
      // no session until the customer has a password only they know (see setFirstPassword)
      throw new ForbiddenException({ statusCode: 403, error: 'CHANGE_PASSWORD', message: 'This is a temporary password. Update the Cyan Bay app, then sign in again to choose your own password.' });
    }
    return { ...(await this.issue('customer', c.id, {})), customer: { id: c.id, number: c.number, name: c.name, status: c.status } };
  }

  private checkTemporary(until: Date) {
    if (until < new Date()) throw new ForbiddenException({ statusCode: 403, error: 'TEMP_PASSWORD_EXPIRED', message: `This temporary password has expired. Call Cyan Bay on ${HELPLINE} for a new one.` });
  }

  /** A random password for the owner to give to a customer. Only the hash is stored, so it can be shown once. */
  async temporaryPassword() {
    const password = Array.from({ length: 8 }, () => TEMP_PASSWORD_CHARS[randomInt(TEMP_PASSWORD_CHARS.length)]).join('');
    const until = new Date(Date.now() + TEMP_PASSWORD_DAYS * 864e5);
    return { password, until, data: { passwordHash: await argon2.hash(password), mustSetPassword: true, tempPasswordUntil: until } };
  }

  /** The customer replaces the owner's temporary password with their own and is signed in. */
  async setFirstPassword(phoneRaw: string, temporary: string, next: string) {
    const phone = normalizePhone(phoneRaw);
    const c = await this.prisma.customer.findUnique({ where: { phone } });
    if (!c?.passwordHash || !c.mustSetPassword || !c.tempPasswordUntil || !(await argon2.verify(c.passwordHash, temporary || ''))) throw new UnauthorizedException('Wrong mobile number or password.');
    if (c.status === 'REJECTED') throw new ForbiddenException(REJECTED_MSG);
    this.checkTemporary(c.tempPasswordUntil);
    this.checkPassword(next);
    if (next === temporary) throw new BadRequestException('Choose a password different from the temporary one.');
    // only if it is still the same temporary password (the owner may have just made a new one)
    const { count } = await this.prisma.customer.updateMany({ where: { id: c.id, passwordHash: c.passwordHash }, data: { passwordHash: await argon2.hash(next), mustSetPassword: false, tempPasswordUntil: null } });
    if (!count) throw new UnauthorizedException('Wrong mobile number or password.');
    await this.audit.log({ kind: 'customer', id: c.id, name: c.name }, 'Password set by the customer', c.number + ' · ' + c.phone);
    return this.customerLogin(phone, next);
  }

  /** Customer app sign-up: creates the customer as waiting for approval and sends an SMS code to set the password. */
  async customerSignup(dto: { name: string; phone: string; address?: string; pinLat?: number; pinLng?: number }) {
    const phone = normalizePhone(dto.phone);
    const name = String(dto.name || '').trim();
    if (name.length < 2) throw new BadRequestException('Enter your name.');
    const existing = await this.prisma.customer.findUnique({ where: { phone } });
    if (existing?.status === 'REJECTED') throw new ForbiddenException(REJECTED_MSG);
    if (existing) throw new ConflictException('This mobile number is already registered. Sign in instead, or use "Forgot password".');
    if (await this.prisma.user.findUnique({ where: { phone } })) throw new ConflictException('This mobile number belongs to a Cyan Bay staff account.');
    const c = await this.prisma.$transaction(async (db) => {
      const c = await db.customer.create({ data: { name, phone, address: dto.address?.trim() || null, status: 'PENDING', addedVia: 'app', pinLat: dto.pinLat ?? null, pinLng: dto.pinLng ?? null, pinSource: dto.pinLat != null ? 'signup' : null } });
      await db.customerStatusLog.create({ data: { customerId: c.id, toStatus: 'PENDING', byName: 'Customer app', reason: 'Signed up in the app' } });
      await this.accounts.ensureCustomerAccount(c, db);
      await this.audit.log({ kind: 'customer', id: c.id, name: c.name }, 'Customer signed up', `${c.number} · ${c.name} · ${c.phone}`, null, {}, db);
      return c;
    });
    await this.requestOtp('customer', phone, 'first-login');
    return { id: c.id, number: c.number, status: c.status, message: 'We sent an SMS code to ' + phone + '. Enter it to set your password.' };
  }

  // ------------------------------------------------------------ SMS codes
  async requestOtp(audience: SubjectKind, phoneRaw: string, purpose: 'first-login' | 'reset') {
    const phone = normalizePhone(phoneRaw);
    const subject = audience === 'staff' ? await this.prisma.user.findUnique({ where: { phone } }) : await this.prisma.customer.findUnique({ where: { phone } });
    // the same answer whether or not the number exists, so numbers cannot be probed
    const generic = { message: 'If this number is registered, an SMS code is on its way.' };
    if (!subject || (audience === 'staff' && !(subject as any).active)) return generic;
    if (audience === 'customer' && (subject as any).status === 'REJECTED') throw new ForbiddenException(REJECTED_MSG);
    const recent = await this.prisma.otpCode.count({ where: { phone, audience, createdAt: { gte: new Date(Date.now() - 15 * 60e3) } } });
    if (recent >= OTP_MAX_PER_15MIN) throw new HttpException('Too many codes requested. Try again in 15 minutes.', 429);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.otpCode.create({ data: { phone, audience, purpose, codeHash: this.otpHash(phone, code), expiresAt: new Date(Date.now() + OTP_MINUTES * 60e3) } });
    await this.sms.send(phone, `Your Cyan Bay code is ${code}. It expires in ${OTP_MINUTES} minutes. Do not share it.`);
    return generic;
  }

  /** Checks the SMS code, sets the new password and signs the person in. */
  async verifyOtp(audience: SubjectKind, phoneRaw: string, code: string, newPassword: string) {
    const phone = normalizePhone(phoneRaw);
    this.checkPassword(newPassword);
    const otp = await this.prisma.otpCode.findFirst({ where: { phone, audience, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    if (!otp) throw new BadRequestException('The code has expired. Ask for a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new BadRequestException('Too many wrong tries. Ask for a new code.');
    if (otp.codeHash !== this.otpHash(phone, String(code || '').trim())) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('Wrong code.');
    }
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
    const hash = await argon2.hash(newPassword);
    if (audience === 'staff') {
      const u = await this.prisma.user.update({ where: { phone }, data: { passwordHash: hash, mustSetPassword: false } });
      await this.revokeAll('staff', u.id);
      await this.audit.log({ kind: 'staff', id: u.id, name: u.name }, otp.purpose === 'reset' ? 'Password reset by SMS code' : 'Password set by SMS code', u.name + ' · ' + u.phone);
      return this.staffLogin(phone, newPassword);
    }
    const c = await this.prisma.customer.update({ where: { phone }, data: { passwordHash: hash, mustSetPassword: false, tempPasswordUntil: null } });
    await this.revokeAll('customer', c.id);
    await this.audit.log({ kind: 'customer', id: c.id, name: c.name }, otp.purpose === 'reset' ? 'Password reset by SMS code' : 'Password set by SMS code', c.number + ' · ' + c.phone);
    return this.customerLogin(phone, newPassword);
  }

  /** Changes the password with the current one. Signs out every other device; this one goes on with the new tokens. */
  async changePassword(actor: Actor, current: string, next: string) {
    this.checkPassword(next);
    const rec: any = actor.kind === 'staff' ? await this.prisma.user.findUnique({ where: { id: actor.id } }) : await this.prisma.customer.findUnique({ where: { id: actor.id } });
    if (!rec?.passwordHash || !(await argon2.verify(rec.passwordHash, current || ''))) throw new BadRequestException('Your current password is not correct.');
    const hash = await argon2.hash(next);
    if (actor.kind === 'staff') await this.prisma.user.update({ where: { id: actor.id }, data: { passwordHash: hash } });
    else await this.prisma.customer.update({ where: { id: actor.id }, data: { passwordHash: hash, mustSetPassword: false, tempPasswordUntil: null } });
    await this.audit.log(actor, 'Password changed', actor.name);
    await this.revokeAll(actor.kind, actor.id);
    return { ok: true, ...(await this.issue(actor.kind, actor.id, actor.kind === 'staff' ? { role: actor.role } : {})) };
  }

  // ------------------------------------------------------------ tokens
  /** Renews a session. The token is used up, but may be repeated for REPEAT_MINUTES after its first use unless the person signed out. */
  async refresh(token: string) {
    const rt = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.sha(String(token || '')) } });
    const tooLate = rt?.usedAt && rt.usedAt.getTime() < Date.now() - REPEAT_MINUTES * 60e3;
    if (!rt || rt.revokedAt || tooLate || rt.expiresAt < new Date()) throw new UnauthorizedException('Sign in again.');
    await this.prisma.refreshToken.updateMany({ where: { id: rt.id, usedAt: null }, data: { usedAt: new Date() } }); // a repeat does not extend the time
    if (rt.subjectType === 'staff') {
      const u = await this.prisma.user.findUnique({ where: { id: rt.subjectId } });
      if (!u?.active) throw new UnauthorizedException('This account is not active.');
      return this.issue('staff', u.id, { role: u.role });
    }
    const c = await this.prisma.customer.findUnique({ where: { id: rt.subjectId } });
    if (!c || c.status === 'REJECTED') throw new ForbiddenException(REJECTED_MSG);
    return this.issue('customer', c.id, {});
  }

  async logout(token: string) {
    const rt = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.sha(String(token || '')) } });
    // with it go the person's used tokens, so the one before this cannot be repeated after signing out
    if (rt) await this.prisma.refreshToken.updateMany({ where: { subjectType: rt.subjectType, subjectId: rt.subjectId, revokedAt: null, OR: [{ id: rt.id }, { usedAt: { not: null } }] }, data: { revokedAt: new Date() } });
    return { ok: true };
  }

  /** After a change of mobile number: codes sent to the old number stop working. */
  dropCodes(audience: SubjectKind, phone: string, db: Db) {
    return db.otpCode.updateMany({ where: { phone, audience, usedAt: null }, data: { usedAt: new Date() } });
  }

  revokeAll(kind: SubjectKind, id: string) {
    return this.prisma.refreshToken.updateMany({ where: { subjectType: kind, subjectId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async me(actor: Actor) {
    if (actor.kind === 'staff') {
      const u = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, include: { branch: true } });
      return { kind: 'staff', id: u.id, name: u.name, phone: u.phone, role: u.role, branch: u.branch ? { id: u.branch.id, name: u.branch.name } : null };
    }
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: actor.id }, include: { area: true } });
    return { kind: 'customer', id: c.id, number: c.number, name: c.name, phone: c.phone, status: c.status, area: c.area ? { id: c.area.id, name: c.area.name, deliveryDays: c.area.deliveryDays } : null };
  }
}
