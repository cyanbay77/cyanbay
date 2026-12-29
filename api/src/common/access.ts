import { ForbiddenException } from '@nestjs/common';
import { Actor } from './auth.types';
import { Db } from './prisma.service';

/** The admin may see the Master branch's customers but only the owner acts on them. */
export async function mayActOn(db: Db, a: Actor, customerId: string) {
  if (a.role !== 'ADMIN') return;
  if (await db.customer.count({ where: { id: customerId, area: { branch: { isMaster: true } } } })) throw new ForbiddenException('Only the owner acts on customers of the Master branch.');
}
