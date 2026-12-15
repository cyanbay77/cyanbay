import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../generated/prisma/enums';
import { PrismaService } from './prisma.service';
import { CUSTOMER_OK, IS_PUBLIC, ROLES } from './decorators';
import { Actor } from './auth.types';

/** Checks the access token on every request and the roles allowed on each endpoint. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthorizedException('Sign in first.');
    let payload: any;
    try { payload = await this.jwt.verifyAsync(token); } catch { throw new UnauthorizedException('Your session has expired. Sign in again.'); }

    let actor: Actor;
    if (payload.kind === 'staff') {
      const u = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!u || !u.active) throw new UnauthorizedException('This account is not active.');
      actor = { kind: 'staff', id: u.id, name: u.name, role: u.role, branchId: u.branchId };
    } else if (payload.kind === 'customer') {
      const c = await this.prisma.customer.findUnique({ where: { id: payload.sub } });
      if (!c) throw new UnauthorizedException('Account not found.');
      if (c.status === 'REJECTED') throw new ForbiddenException('This sign-up was not approved. Please call Cyan Bay on 03-111-128-128.');
      actor = { kind: 'customer', id: c.id, name: c.name };
    } else throw new UnauthorizedException();
    req.actor = actor;

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, targets);
    const customerOk = this.reflector.getAllAndOverride<boolean>(CUSTOMER_OK, targets);
    if (actor.kind === 'customer') {
      if (!customerOk) throw new ForbiddenException('Not available in the customer app.');
      return true;
    }
    if (roles && roles.length && !roles.includes(actor.role!)) throw new ForbiddenException('Your role cannot do this.');
    if (!roles && customerOk) throw new ForbiddenException('Customers only.');
    return true;
  }
}
