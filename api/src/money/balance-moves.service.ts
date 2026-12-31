import { mayActOn } from '../common/access';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';
import { LedgerService } from '../ledger/ledger.service';
import { BottlesService, customerLock, settleMax } from '../bottles/bottles.service';
import { lockFor, money } from '../common/lock';
import { NotifyService } from '../notify/notify.service';

type Dir = 'dep2water' | 'water2dep';

/**
 * Moves balance between a customer's water bill and deposit; his overall balance does not change.
 * The owner posts it at once; an admin's move waits for the owner. Changeable or cancellable until the day is closed.
 */
@Injectable()
export class BalanceMovesService {
  constructor(private prisma: PrismaService, private posting: PostingService, private ledger: LedgerService, private bottles: BottlesService, private audit: AuditService, private notify: NotifyService) {}

  private lines(customerId: string, dir: Dir, amount: number) {
    return dir === 'dep2water'
      ? [{ account: 'dep:' + customerId, debit: amount }, { account: 'ar:' + customerId, credit: amount }]
      : [{ account: 'ar:' + customerId, debit: amount }, { account: 'dep:' + customerId, credit: amount }];
  }

  private check(dir: string, amount: number, reason: string) {
    if (dir !== 'dep2water' && dir !== 'water2dep') throw new BadRequestException('Pick the direction.');
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('Enter the amount in whole rupees.');
    if (String(reason || '').trim().length < 5) throw new BadRequestException('Write the reason (a few words).');
  }

  /** Water bill and deposit now and after the move. */
  async preview(customerId: string, dir: Dir, amount: number) {
    const water = await this.ledger.balance('ar:' + customerId);
    const dep = (await this.bottles.summary(customerId)).due;
    const m = dir === 'water2dep' ? amount : -amount;
    return { water, deposit: dep, waterAfter: water + m, depositAfter: dep - m, overall: water + dep };
  }

  async create(actor: Actor, d: { customerId: string; dir: Dir; amount: number; reason: string; postingDate?: string }) {
    this.check(d.dir, d.amount, d.reason);
    const c = await this.prisma.customer.findUnique({ where: { id: d.customerId } });
    if (!c) throw new NotFoundException('Customer not found.');
    const owner = actor.role === 'OWNER';
    await mayActOn(this.prisma, actor, c.id);
    const date = owner && d.postingDate ? d.postingDate : todayPk();
    if (!isIsoDate(date)) throw new BadRequestException('Pick the posting date.');
    const base = { type: 'balMove', postingDate: date, customerId: c.id, amount: d.amount, note: d.reason.trim(), data: { dir: d.dir, requestedBy: actor.name } };
    const { tx } = owner
      ? await this.posting.post(actor, { ...base, lines: this.lines(c.id, d.dir, d.amount) })
      : await this.posting.post(actor, { ...base, status: 'PENDING', lines: [] });
    if (owner) await this.notify.notify(c.id, 'adjust', `PKR ${d.amount} moved ${d.dir === 'dep2water' ? 'from your deposit to your water bill' : 'from your water bill to your deposit'}. Your total balance is unchanged.`);
    await this.audit.log(actor, owner ? 'Balance moved' : 'Balance move requested', `${tx.ref} · ${c.number} · ${c.name} · PKR ${d.amount} ${d.dir === 'dep2water' ? 'deposit → water bill' : 'water bill → deposit'}`, d.reason);
    return this.view(tx);
  }

  async canSettle(actor: Actor, customerId: string) {
    try { await mayActOn(this.prisma, actor, customerId); return true; } catch (e) { if (e instanceof ForbiddenException) return false; throw e; }
  }

  /** A settlement never takes more than the water owed or the refundable deposit. */
  private async checkSettle(db: Db, customerId: string, amount: number, except?: string) {
    const waiting = (await db.transaction.findMany({ where: { type: 'balMove', customerId, status: 'PENDING', id: except ? { not: except } : undefined } })).filter((t: any) => t.data?.dir === 'dep2water');
    const limit = settleMax(await this.ledger.balance('ar:' + customerId, undefined, db), (await this.bottles.summary(customerId, db)).due, waiting.reduce((s, t) => s + (t.amount ?? 0), 0));
    if (amount > limit) throw new BadRequestException(limit ? `At most ${money(limit)} of the water bill can be settled from the deposit.` : 'Nothing can be settled now: the customer owes no water bill or has no refundable deposit left.');
  }

  /** Decides a bottle return and, with `settleAmount`, pays the water bill from the refundable deposit in the same step. */
  async decideReturn(actor: Actor, moveId: string, d: { qty: number; depositAmount?: number; reason?: string; settleAmount?: number }) {
    const amount = d.settleAmount ?? 0, owner = actor.role === 'OWNER';
    if (amount && !d.qty) throw new BadRequestException('Accept at least one bottle to settle the water bill.');
    let made: any = null;
    const r = await this.bottles.decide(actor, moveId, d.qty, d.depositAmount, d.reason, {
      before: async (db, customerId) => {
        if (amount) await mayActOn(db, actor, customerId);
        const earlier = (await db.transaction.findMany({ where: { type: 'balMove', customerId, status: { in: ['PENDING', 'POSTED'] } } })).filter((t: any) => t.data?.bottleMoveId === moveId);
        for (const t of earlier) {
          if (!owner && (t.status === 'POSTED' || t.createdById !== actor.id)) throw new ForbiddenException('This return has a water settlement. Only the owner can change it.');
          await db.transactionLine.deleteMany({ where: { transactionId: t.id } });
          await db.transaction.update({ where: { id: t.id }, data: { status: 'CANCELLED', data: { ...(t.data as any), settledBy: actor.name, settleReason: 'Bottle return changed' } } });
          await this.audit.log(actor, 'Balance move cancelled', `${t.ref} · PKR ${t.amount}`, 'Bottle return changed', {}, db);
        }
      },
      after: async (db, customerId, qty) => {
        if (!amount) return;
        await this.checkSettle(db, customerId, amount);
        const c = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
        const note = `Water settlement on return of ${qty} × 19L`;
        const { tx } = await this.posting.postWith(db, actor, { type: 'balMove', postingDate: todayPk(), customerId, amount, note, data: { dir: 'dep2water', requestedBy: actor.name, bottleMoveId: moveId },
          ...(owner ? { lines: this.lines(customerId, 'dep2water', amount) } : { status: 'PENDING' as const, lines: [] }) });
        if (owner) await this.notify.notify(customerId, 'adjust', `PKR ${amount} moved from your deposit to your water bill. Your total balance is unchanged.`, db);
        await this.audit.log(actor, owner ? 'Balance moved' : 'Balance move requested', `${tx.ref} · ${c.number} · ${c.name} · PKR ${amount} deposit → water bill`, note, { bottleMoveId: moveId }, db);
        made = tx;
      },
    });
    return { ...r, settlement: made ? this.view(made) : null };
  }

  async pending(actor: Actor) {
    const rows = await this.prisma.transaction.findMany({ where: { type: 'balMove', status: 'PENDING' }, orderBy: { createdAt: 'asc' } });
    const out = [];
    for (const t of rows) {
      const c = await this.prisma.customer.findUniqueOrThrow({ where: { id: t.customerId! } });
      out.push({ ...this.view(t), mine: t.createdById === actor.id, customer: { id: c.id, number: c.number, name: c.name, phone: c.phone }, preview: await this.preview(c.id, (t.data as any).dir, t.amount!) });
    }
    return out;
  }

  /** approve / reject (owner), change (owner, or the admin on his own pending request), cancel/withdraw. */
  async settle(actor: Actor, id: string, action: 'approve' | 'reject' | 'change' | 'cancel', f: { amount?: number; dir?: Dir; reason?: string }) {
    const t = await this.prisma.transaction.findUnique({ where: { id } });
    if (!t || t.type !== 'balMove') throw new NotFoundException('Balance move not found.');
    const owner = actor.role === 'OWNER', mine = t.createdById === actor.id;
    if (t.status === 'REJECTED' || t.status === 'CANCELLED') throw new BadRequestException('This move is already ' + t.status.toLowerCase() + '.');
    if ((action === 'approve' || action === 'reject') && (!owner || t.status !== 'PENDING')) throw new ForbiddenException('Only the owner approves pending moves.');
    if ((action === 'change' || action === 'cancel') && !(owner || (mine && t.status === 'PENDING'))) throw new ForbiddenException('Only the owner can change this move.');
    const dir: Dir = f.dir ?? (t.data as any).dir, amount = f.amount ?? t.amount!, reason = f.reason ?? t.note ?? '';
    if (action === 'reject' && String(f.reason || '').trim().length < 5) throw new BadRequestException('Write the reason (a few words).');
    if (action === 'approve' || action === 'change') this.check(dir, amount, reason);
    const posted = t.status === 'POSTED' || action === 'approve';
    const linked = !!(t.data as any)?.bottleMoveId;
    const r = await this.prisma.$transaction(async (db: Db) => {
      if (linked) {
        await lockFor(db, customerLock(t.customerId!));
        if ((await db.transaction.findUniqueOrThrow({ where: { id } })).status !== t.status) throw new BadRequestException('This move was just changed. Refresh and try again.');
      }
      await db.transactionLine.deleteMany({ where: { transactionId: id } });
      const status = action === 'reject' ? 'REJECTED' : action === 'cancel' ? 'CANCELLED' : posted ? 'POSTED' : 'PENDING';
      if (linked && (action === 'approve' || action === 'change')) {
        if (dir !== 'dep2water') throw new BadRequestException('A water settlement only moves deposit to the water bill.');
        await this.checkSettle(db, t.customerId!, amount, id);
      }
      const u = await db.transaction.update({ where: { id }, data: { status, amount, note: action === 'change' || action === 'approve' ? reason.trim() : t.note, data: { ...(t.data as any), dir, settledBy: actor.name, settleReason: action === 'reject' || action === 'cancel' ? f.reason ?? null : undefined } } });
      if (status === 'POSTED') {
        const accs = await db.account.findMany({ where: { code: { in: ['ar:' + t.customerId, 'dep:' + t.customerId] } } });
        const id_ = (code: string) => accs.find((a) => a.code === code)!.id;
        await db.transactionLine.createMany({ data: this.lines(t.customerId!, dir, amount).map((l: any) => ({ transactionId: id, accountId: id_(l.account), debit: l.debit ?? 0, credit: l.credit ?? 0, postingDate: t.postingDate })) });
      }
      if (action === 'approve') await this.notify.notify(t.customerId!, 'adjust', `PKR ${amount} moved ${dir === 'dep2water' ? 'from your deposit to your water bill' : 'from your water bill to your deposit'}. Your total balance is unchanged.`, db);
      await this.audit.log(actor, { approve: 'Balance move approved', reject: 'Balance move rejected', change: 'Balance move changed', cancel: t.status === 'PENDING' ? 'Balance move withdrawn' : 'Balance move cancelled' }[action], `${t.ref} · PKR ${amount}`, f.reason ?? null, {}, db);
      return u;
    });
    return this.view(r);
  }

  view(t: any) {
    return { id: t.id, ref: t.ref, status: t.status, dir: t.data?.dir, amount: t.amount, reason: t.note, postingDate: fromDbDate(t.postingDate), requestedBy: t.createdBy, createdAt: t.createdAt, settlement: !!t.data?.bottleMoveId };
  }
}
