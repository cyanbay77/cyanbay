import { noteCodes } from '../setup/products';
import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { NotifyService } from '../notify/notify.service';

const EXPIRY_MONTHS = 12;
const addMonths = (iso: string, m: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };

type Entry = { date: Date; kind: string; pts: number; note: string | null; expiresOn: Date | null };
export interface LoyaltyInput { effectiveFrom: string; per19: number; points?: Record<string, number>; signupPts?: number; signupAfter?: number }
/** Kinds of product that can earn points. */
const EARNING = ['BOTTLE', 'OPEN_WATER', 'GOODS'];

/**
 * Loyalty points: earned per 19L bottle and per unit of any other product the owner gives points to (each rule has an effective date),
 * plus a one-time bonus once a new customer has had a number of 19L bottles. Spent only in the store.
 * Each batch expires 12 months after it was earned; spending uses the oldest batch first.
 */
@Injectable()
export class LoyaltyService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService) {}

  onModuleInit() { if (process.env.NODE_ENV !== 'test') this.timer = setInterval(() => this.notifyExpiring().catch((e) => new Logger('Points').warn(e?.message)), 3_600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Alerts each customer once, a month ahead, about points that will expire (checked every hour). */
  async notifyExpiring(asOf = todayPk()) {
    const limit = toDbDate(addMonths(asOf, 1));
    const due = await this.prisma.pointsEntry.findMany({ where: { pts: { gt: 0 }, expiryNotifiedAt: null, expiresOn: { gte: toDbDate(asOf), lte: limit } } });
    let sent = 0;
    for (const customerId of [...new Set(due.map((d) => d.customerId))]) {
      const w = await this.walk(customerId, asOf);
      await this.prisma.$transaction(async (db) => {
        if (w.expiringSoon > 0) { await this.notify.notify(customerId, 'points', `${w.expiringSoon} loyalty points expire on ${new Date(w.expiringOn + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}. Use them in the Store before then.`, db); sent++; }
        await db.pointsEntry.updateMany({ where: { id: { in: due.filter((d) => d.customerId === customerId).map((d) => d.id) } }, data: { expiryNotifiedAt: new Date() } });
      });
    }
    return { sent };
  }

  private ruleOn(date: string, db: Db = this.prisma) { return db.loyaltyRule.findFirst({ where: { effectiveFrom: { lte: toDbDate(date) } }, orderBy: { effectiveFrom: 'desc' } }); }

  /** Adds a rule, or replaces the one with the same start date. Points already earned are not worked out again. */
  async setRule(actor: Actor, d: LoyaltyInput) {
    if (!isIsoDate(d.effectiveFrom) || d.effectiveFrom < todayPk()) throw new BadRequestException('The new points can take effect from today onwards.');
    const signupPts = d.signupPts ?? 0, signupAfter = d.signupAfter ?? 0;
    if ([d.per19, signupPts, signupAfter, ...Object.values(d.points ?? {})].some((v) => !Number.isInteger(v) || v < 0)) throw new BadRequestException('Enter whole points, 0 or more.');
    if (signupPts > 0 && !signupAfter) throw new BadRequestException('Enter after how many 19L bottles the sign-up bonus is given.');
    const products = await this.prisma.product.findMany({ where: { kind: { in: EARNING as any } } });
    const unknown = Object.keys(d.points ?? {}).find((id) => !products.some((p) => p.id === id));
    if (unknown) throw new BadRequestException('Points cannot be given for ' + unknown + '.');
    const points = Object.fromEntries(Object.entries(d.points ?? {}).filter(([id, v]) => id !== 'R19' && v > 0));
    const data = { per19: d.per19, points, signupPts, signupAfter, setById: actor.id };
    await this.prisma.$transaction(async (db) => {
      await db.loyaltyRule.upsert({ where: { effectiveFrom: toDbDate(d.effectiveFrom) }, update: data, create: { effectiveFrom: toDbDate(d.effectiveFrom), ...data } });
      await this.audit.log(actor, 'Loyalty points set', `From ${d.effectiveFrom} · ${d.per19} per 19L${Object.entries(points).map(([k, v]) => ` · ${v} per ${products.find((p) => p.id === k)?.code ?? k}`).join('')}${signupPts ? ` · sign-up ${signupPts} after ${signupAfter} bottles` : ''}`, null, data, db);
    });
    return this.rules();
  }

  /** Every rule, newest first. Only a rule that has not started yet can be removed. */
  async rules() {
    const [rows, users] = await Promise.all([this.prisma.loyaltyRule.findMany({ orderBy: { effectiveFrom: 'desc' } }), this.prisma.user.findMany({ select: { id: true, name: true } })]);
    const today = todayPk(), current = rows.find((r) => fromDbDate(r.effectiveFrom)! <= today)?.id;
    return rows.map((r) => ({ id: r.id, effectiveFrom: fromDbDate(r.effectiveFrom)!, per19: r.per19, points: { R19: r.per19, ...(r.points as Record<string, number>) }, signupPts: r.signupPts, signupAfter: r.signupAfter,
      by: users.find((u) => u.id === r.setById)?.name ?? null, setAt: r.createdAt, state: r.id === current ? 'current' : fromDbDate(r.effectiveFrom)! > today ? 'upcoming' : 'past' }));
  }

  async removeRule(actor: Actor, id: string) {
    const r = await this.prisma.loyaltyRule.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Rule not found.');
    if (fromDbDate(r.effectiveFrom)! <= todayPk()) throw new BadRequestException('These points have already started, so they stay in the history. Add new points from today instead.');
    await this.prisma.$transaction(async (db) => { await db.loyaltyRule.delete({ where: { id } }); await this.audit.log(actor, 'Loyalty points removed', 'From ' + fromDbDate(r.effectiveFrom), null, { per19: r.per19, points: r.points }, db); });
    return this.rules();
  }

  /** Points for what was delivered or bought (called inside the posting's transaction). */
  async earn(db: Db, customerId: string, items: { productId: string; qty: number }[], date: string, txId: string) {
    const rule = await this.ruleOn(date, db);
    if (!rule) return 0;
    const per: Record<string, number> = { ...(rule.points as Record<string, number>), R19: rule.per19 };
    const got = items.filter((i) => i.qty > 0 && per[i.productId] > 0), pts = got.reduce((s, i) => s + i.qty * per[i.productId], 0);
    const add = (kind: string, n: number, note: string) => db.pointsEntry.create({ data: { customerId, kind, pts: n, date: toDbDate(date), expiresOn: toDbDate(addMonths(date, EXPIRY_MONTHS)), txId, note } });
    if (pts > 0) await add('earn', pts, got.map((i) => (i.productId === 'R19' ? `${i.qty} × 19L` : i.productId === 'R13' ? `${i.qty} × 13L` : i.productId === 'OPEN' ? `${i.qty} L open water` : `${i.qty} × ${i.productId}`)).join(', '));
    const bottles = items.filter((i) => i.productId === 'R19').reduce((s, i) => s + i.qty, 0);
    if (bottles && rule.signupPts > 0 && (await this.reachedBonus(db, customerId, bottles, rule.signupAfter, txId))) { await add('signup', rule.signupPts, `Sign-up bonus · ${rule.signupAfter} × 19L reached`); return pts + rule.signupPts; }
    return pts;
  }

  /** The bonus is given once, to customers who joined after the first rule with a bonus started. */
  private async reachedBonus(db: Db, customerId: string, bottles: number, after: number, txId: string) {
    if (await db.pointsEntry.findFirst({ where: { customerId, kind: 'signup' } })) return false;
    const [c, first] = await Promise.all([db.customer.findUniqueOrThrow({ where: { id: customerId } }), db.loyaltyRule.findFirst({ where: { signupPts: { gt: 0 } }, orderBy: { effectiveFrom: 'asc' } })]);
    if (!first || c.joinedOn < first.effectiveFrom) return false;
    const before = await db.transaction.findMany({ where: { customerId, status: 'POSTED', type: { in: ['sale', 'counterSale', 'noqrAllocation'] }, id: { not: txId } }, select: { data: true } });
    const had = before.flatMap((t) => ((t.data as any)?.items ?? []) as { productId: string; qty: number }[]).filter((i) => i.productId === 'R19').reduce((s, i) => s + i.qty, 0);
    return had + bottles >= after;
  }

  /** Points available now for many customers at once. */
  async availableAll(customerIds: string[], asOf = todayPk()) {
    const rows = await this.prisma.pointsEntry.findMany({ where: { customerId: { in: customerIds } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
    const by = new Map<string, Entry[]>();
    for (const r of rows) (by.get(r.customerId) ?? by.set(r.customerId, []).get(r.customerId)!).push(r);
    return new Map([...by].map(([id, r]) => [id, this.walkEntries(r, asOf).available]));
  }

  /** The points history as shown, with today's product codes. */
  async history(customerId: string) {
    const w = await this.walk(customerId), shown = await noteCodes(this.prisma);
    return { ...w, lines: w.lines.map((l) => (l.kind === 'earn' ? { ...l, note: shown(l.note, 'earn') } : l)) };
  }

  /** Walks the entries: batches, oldest spent first, expired at their date. */
  async walk(customerId: string, asOf = todayPk(), db: Db = this.prisma) {
    return this.walkEntries(await db.pointsEntry.findMany({ where: { customerId }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] }), asOf);
  }

  private walkEntries(rows: Entry[], asOf: string) {
    const batches: { left: number; exp: string }[] = [];
    const lines: { date: string; kind: string; pts: number; note: string | null; balance: number }[] = [];
    let bal = 0;
    const expireBefore = (d: string) => {
      for (const b of batches) if (b.left > 0 && b.exp < d) { lines.push({ date: b.exp, kind: 'expire', pts: -b.left, note: 'Points expired', balance: (bal -= b.left) }); b.left = 0; }
    };
    for (const r of rows) {
      const d = fromDbDate(r.date)!;
      expireBefore(d);
      if (r.pts > 0) batches.push({ left: r.pts, exp: fromDbDate(r.expiresOn) ?? addMonths(d, EXPIRY_MONTHS) });
      else { let k = -r.pts; for (const b of batches) { if (!k) break; const t = Math.min(k, b.left); b.left -= t; k -= t; } }
      lines.push({ date: d, kind: r.kind, pts: r.pts, note: r.note, balance: (bal += r.pts) });
    }
    expireBefore(asOf); // a batch expires the day after its expiry date
    const soonLimit = new Date(Date.parse(asOf + 'T00:00:00Z') + 30 * 864e5).toISOString().slice(0, 10);
    const soon = batches.filter((b) => b.left > 0 && b.exp <= soonLimit);
    return { available: Math.max(0, bal), lines: lines.reverse(), expiringSoon: soon.reduce((s, b) => s + b.left, 0), expiringOn: soon.length ? soon.map((b) => b.exp).sort()[0] : null };
  }

  async adjust(actor: Actor, customerId: string, pts: number, note: string) {
    if (!Number.isInteger(pts) || pts === 0) throw new BadRequestException('Enter the points to add or remove.');
    if (String(note || '').trim().length < 5) throw new BadRequestException('Write a note (a few words). The customer sees it.');
    const today = todayPk();
    await this.prisma.$transaction(async (db) => {
      await db.pointsEntry.create({ data: { customerId, kind: 'adjust', pts, date: toDbDate(today), expiresOn: pts > 0 ? toDbDate(addMonths(today, EXPIRY_MONTHS)) : null, note: note.trim(), createdBy: actor.name } });
      await this.notify.notify(customerId, 'points', `Loyalty points ${pts > 0 ? 'added: +' : 'removed: −'}${Math.abs(pts)} · ${note.trim()}`, db);
      await this.audit.log(actor, 'Loyalty points adjusted', `${customerId} · ${pts}`, note, {}, db);
    });
    return this.walk(customerId);
  }
}
