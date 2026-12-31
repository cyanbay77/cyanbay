import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { TxStatus } from '../generated/prisma/enums';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor, lockRoleFor } from '../common/auth.types';
import { isIsoDate, toDbDate } from '../common/dates';

export interface LineInput { account: string; debit?: number; credit?: number }

export interface PostInput {
  type: string;
  postingDate: string;           // YYYY-MM-DD (Pakistan date)
  lines: LineInput[];            // account codes; must balance (the database checks too)
  customerId?: string | null;
  branchId?: string | null;
  amount?: number | null;
  method?: string | null;
  note?: string | null;
  data?: Record<string, unknown>;
  status?: TxStatus;             // PENDING entries carry no lines until approved
  clientId?: string | null;      // idempotency key from the phone
  lockRole?: string;             // defaults from who posts it
  allowNoLines?: boolean;        // a record with no money (e.g. empties only)
}

/**
 * The only way money enters the books. Every posting is one database transaction:
 * the header and all its lines are written together, or nothing is.
 * PostgreSQL itself refuses unbalanced entries and entries in a closed day.
 */
@Injectable()
export class PostingService {
  constructor(private prisma: PrismaService) {}

  private check(input: PostInput) {
    if (!input.type) throw new BadRequestException('Entry type is required.');
    if (!isIsoDate(input.postingDate)) throw new BadRequestException('Posting date must be YYYY-MM-DD.');
    const pending = input.status && input.status !== 'POSTED';
    if (!pending) {
      if (!input.lines?.length && !input.allowNoLines) throw new BadRequestException('An entry needs at least two lines.');
      let dr = 0, cr = 0;
      for (const l of input.lines || []) {
        const d = l.debit ?? 0, c = l.credit ?? 0;
        if (!Number.isInteger(d) || !Number.isInteger(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) throw new BadRequestException('Each line is either a debit or a credit, in whole rupees.');
        dr += d; cr += c;
      }
      if (dr !== cr) throw new BadRequestException(`Debits (${dr}) must equal credits (${cr}).`);
    }
  }

  /** Post inside an existing database transaction (so callers can combine it with other writes). */
  async postWith(db: Db, actor: Actor, input: PostInput) {
    this.check(input);
    if (input.clientId) {
      const dup = await db.transaction.findUnique({ where: { clientId: input.clientId }, include: { lines: true } });
      if (dup) return { tx: dup, duplicate: true }; // the phone sent it again: already posted, nothing changes
    }
    const codes = [...new Set((input.lines || []).map((l) => l.account))];
    const found = codes.length ? await db.account.findMany({ where: { code: { in: codes } } }) : [];
    const accIds: Record<string, string> = {};
    for (const code of codes) {
      const a = found.find((x) => x.code === code);
      if (!a) throw new NotFoundException('Account not found: ' + code);
      accIds[code] = a.id;
    }
    const tx = await db.transaction.create({
      data: {
        type: input.type, postingDate: toDbDate(input.postingDate), createdById: actor.kind === 'staff' ? actor.id : null, createdBy: actor.name,
        lockRole: input.lockRole ?? lockRoleFor(actor), branchId: input.branchId ?? actor.branchId ?? null, customerId: input.customerId ?? null,
        status: input.status ?? 'POSTED', amount: input.amount ?? null, method: input.method ?? null, note: input.note ?? null,
        data: (input.data ?? {}) as Prisma.InputJsonValue, clientId: input.clientId ?? null,
        lines: (input.status && input.status !== 'POSTED') || !input.lines?.length ? undefined : { create: input.lines.map((l) => ({ accountId: accIds[l.account], debit: l.debit ?? 0, credit: l.credit ?? 0, postingDate: toDbDate(input.postingDate) })) },
      },
      include: { lines: true },
    });
    return { tx, duplicate: false };
  }

  async post(actor: Actor, input: PostInput) {
    try {
      return await this.prisma.$transaction((db) => this.postWith(db, actor, input));
    } catch (e: any) {
      if (input.clientId && String(e?.message).includes('client_id')) throw new ConflictException('This entry was already received.');
      throw e;
    }
  }
}
