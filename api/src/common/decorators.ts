import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '../generated/prisma/enums';
import { Actor } from './auth.types';

export const IS_PUBLIC = 'isPublic';
/** No login needed. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = 'roles';
/** Staff roles allowed (customers are refused unless CustomerAllowed is also set). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const CUSTOMER_OK = 'customerOk';
/** Customers (customer app) may call this endpoint. */
export const CustomerAllowed = () => SetMetadata(CUSTOMER_OK, true);

export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => ctx.switchToHttp().getRequest().actor);
