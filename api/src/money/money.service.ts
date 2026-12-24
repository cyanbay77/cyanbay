import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { lockFor, money } from '../common/lock';
import { Actor } from '../common/auth.types';
import { isIsoDate, todayPk } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PostingService, LineInput } from '../ledger/posting.service';
import { BottlesService } from '../bottles/bottles.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { NotifyService } from '../notify/notify.service';

/** Posted by other screens, never picked as a category: count differences, customer adjustments, stock bought. */
const NOT_PICKED = ['exp:shortage', 'exp:adjust', 'exp:stock'];
const REP_CATEGORIES = ['exp:fuel', 'exp:meals', 'exp:repairs', 'exp:utilities', 'exp:filters'];

/** Cash expenses (branch rep, admin, owner) and JazzCash / bank entries (accountant, owner). */
@Injectable()
export class MoneyService {
  constructor(private prisma: PrismaService, private posting: PostingService, private bottles: BottlesService, private audit: AuditService, private notify: NotifyService) {}

  /** Categories a person can pick. Branch reps get the ones paid at a counter. */
  async expenseCategories(actor: Actor) {
    return this.prisma.account.findMany({ where: { code: actor.role === 'BRANCH_REP' ? { in: REP_CATEGORIES } : { startsWith: 'exp:', notIn: NOT_PICKED }, active: true }, select: { code: true, name: true }, orderBy: { name: 'asc' } });
  }

  /** A category the owner has not switched off. */
  private async checkCategory(code: string | undefined, db: Db = this.prisma) {
    const c = code?.startsWith('exp:') ? await db.account.findUnique({ where: { code } }) : null;
    if (!c?.active) throw new BadRequestException('Pick the expense category.');
  }

  /** Checks a cash expense and works out its lines. A branch rep cannot pay more than the cash he holds. */
  async planExpense(actor: Actor, d: { amount: number; category: string; note: string }, db: Db = this.prisma) {
    if (!d.category?.startsWith('exp:') || NOT_PICKED.includes(d.category)) throw new BadRequestException('Pick the expense category.');
    await this.checkCategory(d.category, db);
    if (!Number.isInteger(d.amount) || d.amount <= 0) throw new BadRequestException('Enter the amount in whole rupees.');
    const note = String(d.note || '').trim();
    if (note.length < 3) throw new BadRequestException('Write what it was for.');
    if (actor.role === 'BRANCH_REP') {
      await lockFor(db, 'cash:' + actor.id);
      const sent = (await db.handover.aggregate({ where: { fromUserId: actor.id, kind: 'CASH', status: 'OPEN' }, _sum: { amount: true } }))._sum.amount ?? 0;
      const agg = (await db.transactionLine.aggregate({ where: { account: { code: 'cash:' + actor.id } }, _sum: { debit: true, credit: true } }))._sum, held = (agg.debit ?? 0) - (agg.credit ?? 0) - sent;
      if (d.amount > held) throw new BadRequestException(`You hold only ${money(Math.max(0, held))}. An expense can't be more than the cash with you.`);
    }
    return { amount: d.amount, note, data: { category: d.category }, lines: [{ account: d.category, debit: d.amount }, { account: 'cash:' + actor.id, credit: d.amount }] };
  }

  async cashExpense(actor: Actor, d: { amount: number; category: string; note: string; clientId?: string }) {
    return this.prisma.$transaction(async (db) => {
      const e = await this.planExpense(actor, d, db);
      const { tx } = await this.posting.postWith(db, actor, { type: 'expense', postingDate: todayPk(), amount: e.amount, method: 'cash', note: e.note, clientId: d.clientId, data: e.data, lines: e.lines });
      return { ref: tx.ref };
    });
  }

  /**
   * JazzCash / bank:
   *   receipt  — money in; with a customer it follows the default split (water bill, deposit due, advance); without, other income
   *   expense  — money out for an expense category
   *   toOwner  — transfer to the owner (owner's cash)
   */
  async bankEntry(actor: Actor, d: { account: 'jazz' | 'bank'; kind: 'receipt' | 'expense' | 'toOwner'; amount: number; customerId?: string; category?: string; note?: string; reference?: string; postingDate?: string }) {
    if (!['jazz', 'bank'].includes(d.account)) throw new BadRequestException('Pick JazzCash or bank.');
    if (!Number.isInteger(d.amount) || d.amount <= 0) throw new BadRequestException('Enter the amount in whole rupees.');
    const date = d.postingDate || todayPk();
    if (!isIsoDate(date) || date > todayPk()) throw new BadRequestException('Pick a posting date up to today.');
    if (actor.role !== 'OWNER' && date !== todayPk()) {
      const last = await this.prisma.dayClose.findFirst({ where: { role: 'accountant', reopenedAt: null }, orderBy: { date: 'desc' } });
      if (last && date <= last.date.toISOString().slice(0, 10)) throw new ForbiddenException('That day is closed. Only the owner can post before the last close.');
    }
    const lines: LineInput[] = [];
    let split = null as any, customerId: string | null = null;
    if (d.kind === 'receipt') {
      lines.push({ account: d.account, debit: d.amount });
      if (d.customerId) {
        const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
        if (!c) throw new BadRequestException('Customer not found.');
        customerId = c.id;
        const w = await this.prisma.transactionLine.aggregate({ where: { account: { code: 'ar:' + c.id } }, _sum: { debit: true, credit: true } });
        split = DeliveriesService.split(d.amount, (w._sum.debit ?? 0) - (w._sum.credit ?? 0), (await this.bottles.summary(c.id)).due);
        if (split.water + split.advance) lines.push({ account: 'ar:' + c.id, credit: split.water + split.advance });
        if (split.deposit) lines.push({ account: 'dep:' + c.id, credit: split.deposit });
      } else lines.push({ account: 'rev:other', credit: d.amount });
    } else if (d.kind === 'expense') {
      await this.checkCategory(d.category);
      lines.push({ account: d.category!, debit: d.amount }, { account: d.account, credit: d.amount });
    } else if (d.kind === 'toOwner') {
      const owner = await this.prisma.user.findFirst({ where: { role: 'OWNER', active: true } });
      if (!owner) throw new BadRequestException('No owner account.');
      lines.push({ account: 'cash:' + owner.id, debit: d.amount }, { account: d.account, credit: d.amount });
    } else throw new BadRequestException('Unknown entry type.');
    const { tx } = await this.posting.post(actor, { type: d.kind === 'receipt' ? 'payment' : d.kind === 'expense' ? 'expense' : 'transfer', postingDate: date, customerId, amount: d.amount, method: d.account,
      note: [d.note?.trim(), d.reference ? 'Ref ' + d.reference : ''].filter(Boolean).join(' · ') || null, data: { kind: d.kind, account: d.account, category: d.category ?? null, reference: d.reference ?? null, split }, lines });
    await this.audit.log(actor, d.account === 'jazz' ? 'JazzCash entry' : 'Bank entry', `${tx.ref} · ${d.kind} · PKR ${d.amount}`);
    if (customerId && !String(d.note || '').includes('Payment notice')) await this.notify.notify(customerId, 'payment', `Payment received: PKR ${d.amount} by ${d.account === 'jazz' ? 'JazzCash' : 'bank transfer'}${d.reference ? ' · ' + d.reference : ''}`);
    return { ref: tx.ref, split };
  }
}
