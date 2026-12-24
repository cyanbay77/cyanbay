import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { lockFor, money } from '../common/lock';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from './accounts.service';
import { PostingService } from './posting.service';

/** Entries between our own people and accounts; everything else involves a customer, a supplier or a cost. */
export const INTERNAL = ['handover', 'stockHandover', 'transfer', 'shortage', 'adjust', 'stockAdjust'];
const GROUPS: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Admin', BRANCH_REP: 'Branch reps', RIDER: 'Riders' };

@Injectable()
export class LedgerService {
  constructor(private prisma: PrismaService, private accounts: AccountsService, private posting: PostingService, private audit: AuditService) {}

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
  async balance(code: string, upTo?: string, db: Db = this.prisma) {
    const acc = await this.accounts.byCode(code, db);
    const agg = await db.transactionLine.aggregate({ where: { accountId: acc.id, postingDate: upTo ? { lte: toDbDate(upTo) } : undefined }, _sum: { debit: true, credit: true } });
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
      include: { transaction: { include: { lines: { include: { account: { select: { code: true, name: true } } } } } } },
      orderBy: [{ postingDate: 'asc' }, { transaction: { createdAt: 'asc' } }],
    });
    const staff = actor.kind === 'staff', ids = staff ? [...new Set(lines.flatMap((l) => [l.transaction.customerId, (l.transaction.data as any)?.allocatedTo]).filter(Boolean) as string[])] : [];
    const customers = new Map((await this.prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, number: true } })).map((c) => [c.id, c]));
    const other = (l: (typeof lines)[number]) => {
      const t = l.transaction, c = customers.get(t.customerId ?? (t.data as any)?.allocatedTo ?? '');
      const text = c && !code.endsWith(c.id) ? `${c.name} · ${c.number}` : [...new Set(t.lines.filter((x) => x.accountId !== acc.id && (x.debit > 0) !== (l.debit > 0)).map((x) => x.account.name))].join(', ');
      return { counterparty: text || (t.type === 'counterSale' || t.type === 'bottleSale' ? 'Walk-in customer' : ''), customerId: c?.id ?? null, internal: INTERNAL.includes(t.type) };
    };
    const transit = staff && acc.userId ? (await this.prisma.handover.aggregate({ where: { fromUserId: acc.userId, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0 : 0;
    let run = opening;
    const rows = lines.map((l) => {
      run += l.debit - l.credit;
      return { id: l.transactionId, ref: l.transaction.ref, type: l.transaction.type, postingDate: fromDbDate(l.postingDate), createdAt: l.transaction.createdAt, by: l.transaction.createdBy, note: l.transaction.note, debit: l.debit, credit: l.credit, balance: run, ...(staff ? other(l) : {}) };
    });
    return { account: { code: acc.code, name: acc.name, type: acc.type }, from: from ?? null, to: to ?? null, opening, closing: run, ...(staff ? { transit } : {}), rows: rows.reverse() };
  }

  /** Balances of company and staff accounts (customer accounts are read per customer). */
  async listAccounts(actor: Actor) {
    const rows = await this.prisma.$queryRaw<{ code: string; name: string; type: string; balance: bigint; role: string | null; branch: string | null }[]>`
      SELECT b.code, b.name, b.type::text AS type, b.balance, u.role::text AS role, br.name AS branch FROM account_balances b JOIN accounts a ON a.id = b.account_id
        LEFT JOIN users u ON u.id = a.user_id LEFT JOIN branches br ON br.id = u.branch_id
      WHERE a.active AND b.code NOT LIKE 'ar:%' AND b.code NOT LIKE 'dep:%' ORDER BY b.code`;
    const out = [];
    for (const r of rows) if (actor.role === 'OWNER' || (await this.canRead(actor, r.code))) out.push({ code: r.code, name: r.name, type: r.type, balance: Number(r.balance), branch: r.branch,
      group: GROUPS[r.role ?? ''] ?? (['jazz', 'bank'].includes(r.code) ? 'Accounts' : r.code.startsWith('rev:') ? 'Sales and income' : r.code.startsWith('exp:') ? 'Expenses' : 'Other') });
    return out;
  }

  /** Owner's correction of the cash a person or account holds: money in or out with a reason. It goes to cash shortages and excess. */
  async adjust(actor: Actor, d: { holder: string; dir: 'in' | 'out'; amount: number; note: string; date?: string }) {
    const date = d.date ?? todayPk();
    if (!isIsoDate(date) || date > todayPk()) throw new BadRequestException('Pick a date up to today.');
    if (!d.holder.startsWith('cash:') && !['jazz', 'bank'].includes(d.holder)) throw new BadRequestException('Pick whose cash to adjust.');
    const acc = await this.accounts.byCode(d.holder);
    return this.prisma.$transaction(async (db) => {
      await lockFor(db, d.holder);
      const sent = acc.userId ? (await db.handover.aggregate({ where: { fromUserId: acc.userId, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0 : 0, free = (await this.balance(d.holder, undefined, db)) - sent;
      if (d.dir === 'out' && d.amount > free) throw new BadRequestException(`${acc.name}: only ${money(Math.max(0, free))} is there to take out.`);
      const [debit, credit] = d.dir === 'in' ? [d.holder, 'exp:shortage'] : ['exp:shortage', d.holder];
      const { tx } = await this.posting.postWith(db, actor, { type: 'adjust', postingDate: date, amount: d.amount, note: d.note.trim(), data: { holder: d.holder, dir: d.dir }, lines: [{ account: debit, debit: d.amount }, { account: credit, credit: d.amount }] });
      await this.audit.log(actor, 'Ledger adjustment', `${tx.ref} · ${acc.name} · ${money(d.amount)} ${d.dir}`, d.note.trim(), {}, db);
      return { ref: tx.ref };
    });
  }
}
