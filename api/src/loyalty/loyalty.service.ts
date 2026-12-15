import { BadRequestException, Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { fromDbDate, isIsoDate, todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { NotifyService } from '../notify/notify.service';

const EXPIRY_MONTHS = 12;
const addMonths = (iso: string, m: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };

/**
 * Loyalty points: earned per 19L bottle delivered or refilled (owner sets the rate with an effective date), spent only in the store.
 * Each batch expires 12 months after it was earned; spending uses the oldest batch first.
 */
@Injectable()
export class LoyaltyService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService) {}

  async rateOn(date: string, db: Db = this.prisma) {
    const r = await db.loyaltyRule.findFirst({ where: { effectiveFrom: { lte: toDbDate(date) } }, orderBy: { effectiveFrom: 'desc' } });
    return r?.per19 ?? 0;
  }

  async setRate(actor: Actor, effectiveFrom: string, per19: number) {
    if (!isIsoDate(effectiveFrom) || effectiveFrom < todayPk()) throw new BadRequestException('The new rate can take effect from today onwards.');
    if (!Number.isInteger(per19) || per19 < 0) throw new BadRequestException('Enter whole points, 0 or more.');
    await this.prisma.loyaltyRule.upsert({ where: { effectiveFrom: toDbDate(effectiveFrom) }, update: { per19, setById: actor.id }, create: { effectiveFrom: toDbDate(effectiveFrom), per19, setById: actor.id } });
    await this.audit.log(actor, 'Loyalty rate set', `${per19} points per 19L from ${effectiveFrom}`);
    return this.rules();
  }

  async rules() {
    return (await this.prisma.loyaltyRule.findMany({ orderBy: { effectiveFrom: 'desc' } })).map((r) => ({ effectiveFrom: fromDbDate(r.effectiveFrom), per19: r.per19 }));
  }

  /** Points for 19L bottles delivered or refilled (called inside the posting's transaction). */
  async earn(db: Db, customerId: string, bottles19: number, date: string, txId: string) {
    const per = await this.rateOn(date, db);
    const pts = per * bottles19;
    if (pts <= 0) return 0;
    await db.pointsEntry.create({ data: { customerId, kind: 'earn', pts, date: toDbDate(date), expiresOn: toDbDate(addMonths(date, EXPIRY_MONTHS)), txId, note: `${bottles19} × 19L` } });
    return pts;
  }

  /** Walks the entries: batches, oldest spent first, expired at their date. */
  async walk(customerId: string, asOf = todayPk(), db: Db = this.prisma) {
    const rows = await db.pointsEntry.findMany({ where: { customerId }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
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
