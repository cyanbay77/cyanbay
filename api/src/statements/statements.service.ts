import { noteCodes } from '../setup/products';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { BottlesService } from '../bottles/bottles.service';
import { buildCombined, LedgerPiece, MovePiece, Totals, TxMeta } from './combined-statement';

/** Statements that span more than one of a customer's accounts. */
@Injectable()
export class StatementsService {
  constructor(private prisma: PrismaService, private bottles: BottlesService) {}

  /**
   * Water bill and deposit together, between two posting dates (both included; `to` defaults to today, no `from` =
   * since the account opened). Each transaction is at most two rows (charge, cash); see combined-statement.ts.
   * Opening and closing are worked out from the ledger and the bottle moves, so any past range is right too.
   */
  async combined(actor: Actor, customerId: string, from?: string, to?: string) {
    if (actor.kind === 'customer' && actor.id !== customerId) throw new ForbiddenException();
    if (from != null && !isIsoDate(from)) throw new BadRequestException('from must be a date (YYYY-MM-DD).');
    if (to != null && !isIsoDate(to)) throw new BadRequestException('to must be a date (YYYY-MM-DD).');
    const end = to ?? todayPk();
    if (from && from > end) throw new BadRequestException('from must be on or before to.');
    const c = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!c) throw new NotFoundException('Customer not found.');

    const accounts = await this.prisma.account.findMany({ where: { code: { in: ['ar:' + c.id, 'dep:' + c.id] } } });
    const ar = accounts.find((a) => a.code === 'ar:' + c.id), dep = accounts.find((a) => a.code === 'dep:' + c.id);

    // debits minus credits on an account, for posting dates before `before` (exclusive) or up to `upTo` (inclusive)
    const owed = async (accountId: string | undefined, range: { before?: string; upTo?: string }) => {
      if (!accountId) return 0;
      const postingDate = range.before ? { lt: toDbDate(range.before) } : range.upTo ? { lte: toDbDate(range.upTo) } : undefined;
      const agg = await this.prisma.transactionLine.aggregate({ where: { accountId, postingDate }, _sum: { debit: true, credit: true } });
      return (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
    };

    // Deposit needed at a point: the walk is in posting order, so take the last step dated in range.
    const walk = await this.bottles.walk(c.id);
    const neededThrough = (last: (day: string) => boolean) => {
      let n = 0;
      for (const s of walk.steps) if (last(fromDbDate(s.move.postingDate)!)) n = s.needAfter;
      return n;
    };

    // Deposit owed = needed − paid; dep: is a liability, so debits − credits = −paid.
    const openingWater = from ? await owed(ar?.id, { before: from }) : 0;
    const openingDeposit = from ? neededThrough((d) => d < from) + (await owed(dep?.id, { before: from })) : 0;
    const closingWater = await owed(ar?.id, { upTo: end });
    const closingDeposit = neededThrough((d) => d <= end) + (await owed(dep?.id, { upTo: end }));
    const opening: Totals = { water: openingWater, deposit: openingDeposit, total: openingWater + openingDeposit };
    const closing: Totals = { water: closingWater, deposit: closingDeposit, total: closingWater + closingDeposit };

    // Lines in the range
    const inRange = (d: string) => (!from || d >= from) && d <= end;
    const ids = [ar?.id, dep?.id].filter(Boolean) as string[];
    const lines = ids.length
      ? await this.prisma.transactionLine.findMany({
          where: { accountId: { in: ids }, postingDate: { gte: from ? toDbDate(from) : undefined, lte: toDbDate(end) } },
          include: { transaction: true },
        })
      : [];
    const shown = await noteCodes(this.prisma);
    const meta = (t: { id: string; ref: string; type: string; note: string | null; method: string | null; createdAt: Date }): TxMeta =>
      ({ id: t.id, ref: t.ref, type: t.type, note: shown(t.note, t.type), method: t.method, createdAt: t.createdAt });
    const ledger: LedgerPiece[] = lines.map((l) => ({
      account: l.accountId === ar?.id ? 'water' : 'deposit',
      debit: l.debit,
      credit: l.credit,
      date: fromDbDate(l.postingDate)!,
      tx: meta(l.transaction),
    }));

    const steps = walk.steps.filter((s) => s.move.status === 'POSTED' && s.needAfter !== s.needBefore && inRange(fromDbDate(s.move.postingDate)!));
    const txIds = [...new Set(steps.map((s) => s.move.transactionId).filter(Boolean) as string[])];
    const txs = txIds.length ? await this.prisma.transaction.findMany({ where: { id: { in: txIds } } }) : [];
    const moves: MovePiece[] = steps.map((s) => {
      const t = txs.find((x) => x.id === s.move.transactionId);
      return {
        moveId: s.move.id,
        kind: s.move.kind,
        date: fromDbDate(s.move.postingDate)!,
        createdAt: s.move.createdAt,
        bottlesChange: s.change,
        depositNeededChange: s.needAfter - s.needBefore,
        tx: t ? meta(t) : null,
      };
    });

    const rows = buildCombined(ledger, moves, opening);
    return { customer: { id: c.id, number: c.number, name: c.name }, from: from ?? null, to: end, opening, closing, rows };
  }
}
