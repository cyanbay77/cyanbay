import { Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';

/** Writes to the permanent audit log (the database refuses edits and deletes). */
@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  log(actor: Actor | null, action: string, target: string, reason?: string | null, data?: object, db: Db = this.prisma) {
    return db.auditLog.create({ data: { actorId: actor?.id ?? null, actorName: actor?.name ?? 'System', action, target, reason: reason ?? null, data: (data ?? {}) as any } });
  }

  list(q: { from?: string; to?: string; take?: number }) {
    return this.prisma.auditLog.findMany({
      where: { at: { gte: q.from ? new Date(q.from + 'T00:00:00+05:00') : undefined, lte: q.to ? new Date(q.to + 'T23:59:59.999+05:00') : undefined } },
      orderBy: { at: 'desc' }, take: Math.min(q.take ?? 200, 1000),
    }).then((rows) => rows.map((r) => ({ ...r, id: r.id.toString() })));
  }
}
