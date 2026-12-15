import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, toDbDate } from '../common/dates';
import { AccountsService } from './accounts.service';

@Injectable()
export class LedgerService {
  constructor(private prisma: PrismaService, private accounts: AccountsService) {}

  /** Who may read which ledger: owner everything; admin not the Master branch; accountant JazzCash and bank; others their own cash. */
  async canRead(actor: Actor, code: string): Promise<boolean> {
    if (actor.kind === 'customer') return code === 'ar:' + actor.id || code === 'dep:' + actor.id;
    if (actor.role === 'OWNER') return true;
    const acc = await this.prisma.account.findUnique({ where: { code }, include: { user: true } });
    if (!acc) return false;
    if (actor.role === 'ACCOUNTANT') return code === 'jazz' || code === 'bank';
    if (actor.role === 'ADMIN') {
      if (acc.branchId) { const b = await this.prisma.branch.findUnique({ where: { id: acc.branchId } }); if (b?.isMaster) return false; }
      if (acc.user?.role === 'OWNER') return false;
      return !['jazz', 'bank', 'equity'].includes(code) && !code.startsWith('rev:') && !code.startsWith('exp:');
    }
    return code === 'cash:' + actor.id; // branch rep, rider
  }

  /** Account balance on a date (debits minus credits). */
  async balance(code: string, upTo?: string) {
    const acc = await this.accounts.byCode(code);
    const agg = await this.prisma.transactionLine.aggregate({ where: { accountId: acc.id, postingDate: upTo ? { lte: toDbDate(upTo) } : undefined }, _sum: { debit: true, credit: true } });
    return (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
  }

  /** A ledger between two posting dates, newest first, with opening, running balance and closing. */
  async ledger(actor: Actor, code: string, from?: string, to?: string) {
    if (!(await this.canRead(actor, code))) throw new ForbiddenException('You cannot see this ledger.');
    const acc = await this.accounts.byCode(code);
    const before = from ? await this.prisma.transactionLine.aggregate({ where: { accountId: acc.id, postingDate: { lt: toDbDate(from) } }, _sum: { debit: true, credit: true } }) : null;
    const opening = before ? (before._sum.debit ?? 0) - (before._sum.credit ?? 0) : 0;
    const lines = await this.prisma.transactionLine.findMany({
      where: { accountId: acc.id, postingDate: { gte: from ? toDbDate(from) : undefined, lte: to ? toDbDate(to) : undefined } },
      include: { transaction: true },
      orderBy: [{ postingDate: 'asc' }, { transaction: { createdAt: 'asc' } }],
    });
    let run = opening;
    const rows = lines.map((l) => {
      run += l.debit - l.credit;
      return { ref: l.transaction.ref, type: l.transaction.type, postingDate: fromDbDate(l.postingDate), createdAt: l.transaction.createdAt, by: l.transaction.createdBy, note: l.transaction.note, debit: l.debit, credit: l.credit, balance: run };
    });
    return { account: { code: acc.code, name: acc.name, type: acc.type }, from: from ?? null, to: to ?? null, opening, closing: run, rows: rows.reverse() };
  }

  /** Balances of company and staff accounts (customer accounts are read per customer). */
  async listAccounts(actor: Actor) {
    const rows = await this.prisma.$queryRaw<{ code: string; name: string; type: string; balance: bigint }[]>`
      SELECT b.code, b.name, b.type::text AS type, b.balance FROM account_balances b JOIN accounts a ON a.id = b.account_id
      WHERE a.active AND b.code NOT LIKE 'ar:%' AND b.code NOT LIKE 'dep:%' ORDER BY b.code`;
    const out = [];
    for (const r of rows) if (actor.role === 'OWNER' || (await this.canRead(actor, r.code))) out.push({ code: r.code, name: r.name, type: r.type, balance: Number(r.balance) });
    return out;
  }
}
