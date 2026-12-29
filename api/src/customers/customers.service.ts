import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CustomerStatus } from '../generated/prisma/enums';
import { Prisma } from '../generated/prisma/client';
import { Db, PrismaService } from '../common/prisma.service';
import { Actor, canViewAll } from '../common/auth.types';
import { mayActOn } from '../common/access';
import { fromDbDate, todayPk, toDbDate } from '../common/dates';
import { normalizePhone } from '../common/phone';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from '../ledger/accounts.service';
import { LedgerService } from '../ledger/ledger.service';
import { PricingService } from '../setup/pricing.service';

export interface ApproveInput { openingBottles?: number; areaId: string; prices?: Record<string, number>; creditLimit?: number; overpayLimit?: number; commercial?: boolean; payStyle?: string }

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService, private audit: AuditService, private accounts: AccountsService, private pricing: PricingService, private ledger: LedgerService, private auth: AuthService) {}

  /** The password hash never leaves the server. */
  private safe<T extends { passwordHash: string | null }>(c: T): Omit<T, 'passwordHash'> { const { passwordHash, ...rest } = c; return rest; }

  label(c: { name: string; number: string; phone: string }) { return `${c.number} · ${c.name} · ${c.phone}`; }

  /** Which customers a staff member may see: owner and admin all; rider his areas; rep search only (no Master branch). */
  private async scope(actor: Actor): Promise<Prisma.CustomerWhereInput> {
    if (canViewAll(actor)) return {};
    if (actor.role === 'RIDER') return { area: { riderId: actor.id } };
    return { OR: [{ areaId: null }, { area: { branch: { isMaster: false } } }] };
  }

  async list(actor: Actor, q: { q?: string; status?: CustomerStatus; areaId?: string; take?: number; skip?: number }) {
    const text = String(q.q || '').trim();
    if (actor.role === 'BRANCH_REP' && text.length < 2) return { total: 0, rows: [] }; // reps find a customer by search (counter)
    // names in any order, "CB000110" or "CB 110" for CB-000110, and +92 / 0092 / 92 for a leading 0
    const words = text.split(/\s+/), cb = /^cb[\s-]*(\d+)$/i.exec(text)?.[1];
    const intl = /^[+\d\s()-]+$/.test(text) ? /^(?:00)?92(3\d+)$/.exec(text.replace(/\D/g, ''))?.[1] : undefined;
    const where: Prisma.CustomerWhereInput = { AND: [await this.scope(actor), q.status ? { status: q.status } : {}, q.areaId ? { areaId: q.areaId } : {},
      text ? { OR: [{ AND: words.map((w) => ({ name: { contains: w, mode: 'insensitive' as const } })) }, ...(cb ? [{ number: { contains: cb } }] : []), ...(intl ? [{ phone: { contains: '0' + intl } }] : []), { number: { contains: text, mode: 'insensitive' } }, { phone: { contains: text.replace(/\D/g, '') || text } }, { idn: { contains: text, mode: 'insensitive' } }] } : {}] };
    const [total, rows] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({ where, include: { area: { include: { branch: true } } }, orderBy: { number: 'asc' }, take: Math.min(q.take ?? 50, 500), skip: q.skip ?? 0 }),
    ]);
    const out = [];
    for (const c of rows) out.push({ id: c.id, number: c.number, idn: c.idn, name: c.name, phone: c.phone, address: c.address, status: c.status, joinedOn: fromDbDate(c.joinedOn), addedVia: c.addedVia, area: c.area ? { id: c.area.id, name: c.area.name, isMaster: c.area.branch.isMaster } : null, creditLimit: c.creditLimit, balance: await this.ledger.balance('ar:' + c.id) });
    return { total, rows: out };
  }

  async get(actor: Actor, id: string) {
    const c = await this.prisma.customer.findFirst({ where: { AND: [{ id }, actor.kind === 'customer' ? {} : await this.scope(actor)] }, include: { salesPerson: true, area: { include: { branch: true } }, statusLog: { orderBy: { at: 'desc' } } } });
    if (!c || (actor.kind === 'customer' && actor.id !== id)) throw new NotFoundException('Customer not found.');
    const prices = await this.pricing.customerPrices(c.id);
    return {
      id: c.id, number: c.number, idn: c.idn, name: c.name, phone: c.phone, address: c.address, status: c.status, commercial: c.commercial,
      area: c.area ? { id: c.area.id, name: c.area.name, branchId: c.area.branchId, ...(actor.kind === 'staff' ? { isMaster: c.area.branch.isMaster } : {}), deliveryDays: c.area.deliveryDays } : null,
      creditLimit: c.creditLimit, overpayLimit: c.overpayLimit, payStyle: c.payStyle, pin: c.pinLat != null ? { lat: Number(c.pinLat), lng: Number(c.pinLng), source: c.pinSource } : null,
      joinedOn: fromDbDate(c.joinedOn), approvedOn: fromDbDate(c.approvedOn), addedVia: c.addedVia,
      prices, waterBalance: await this.ledger.balance('ar:' + c.id),
      salesPerson: actor.kind === 'staff' && c.salesPerson ? { id: c.salesPerson.id, name: c.salesPerson.name } : undefined,
      signIn: actor.kind === 'staff' ? { state: !c.mustSetPassword && c.passwordHash ? 'set' : c.tempPasswordUntil ? 'temporary' : 'none', temporaryUntil: c.mustSetPassword ? c.tempPasswordUntil : null } : undefined,
      statusLog: actor.kind === 'staff' ? c.statusLog.map((s) => ({ from: s.fromStatus, to: s.toStatus, by: s.byName, reason: s.reason, at: s.at })) : undefined,
    };
  }

  private async setStatus(db: Db, actor: Actor, c: { id: string; status: CustomerStatus; name: string; number: string; phone: string }, to: CustomerStatus, reason: string | null, action: string, extra: Prisma.CustomerUpdateInput = {}) {
    const u = await db.customer.update({ where: { id: c.id }, data: { status: to, ...extra } });
    await db.customerStatusLog.create({ data: { customerId: c.id, fromStatus: c.status, toStatus: to, byId: actor.id, byName: actor.name, reason } });
    await this.audit.log(actor, action, this.label(c), reason, {}, db);
    return this.safe(u);
  }

  /** Staff adds a customer. The owner's go live at once with the area's prices and a temporary password; others wait for the owner. */
  async create(actor: Actor, d: { name: string; phone: string; address?: string; areaId: string; idn?: string; commercial?: boolean; salesPersonId?: string; creditLimit?: number; overpayLimit?: number }) {
    const phone = normalizePhone(d.phone);
    if (actor.role !== 'OWNER' && (d.creditLimit != null || d.overpayLimit != null)) throw new ForbiddenException('Only the owner sets limits.');
    if (await this.prisma.customer.findUnique({ where: { phone } })) throw new ConflictException('This mobile number is already registered.');
    const area = await this.prisma.serviceArea.findUnique({ where: { id: d.areaId }, include: { branch: true } });
    if (!area || (area.branch.isMaster && actor.role !== 'OWNER')) throw new BadRequestException('Pick the service area.');
    await this.checkSalesPerson(d.salesPersonId);
    const owner = actor.role === 'OWNER';
    const temp = owner ? await this.auth.temporaryPassword() : null;
    return this.prisma.$transaction(async (db) => {
      const c = await db.customer.create({ data: { name: d.name.trim(), phone, address: d.address?.trim() || null, areaId: area.id, idn: d.idn?.trim() || null, commercial: !!d.commercial, creditLimit: d.creditLimit ?? undefined, overpayLimit: d.overpayLimit ?? undefined, salesPersonId: d.salesPersonId ?? null, status: owner ? 'ACTIVE' : 'PENDING', addedVia: 'staff', addedById: actor.id, approvedOn: owner ? toDbDate(todayPk()) : null, approvedById: owner ? actor.id : null, ...temp?.data } });
      await db.customerStatusLog.create({ data: { customerId: c.id, toStatus: c.status, byId: actor.id, byName: actor.name, reason: owner ? 'Added by the owner' : 'Added, waiting for owner approval' } });
      await this.accounts.ensureCustomerAccount(c, db);
      if (owner) await this.copyAreaPrices(db, actor, c.id, area.id, todayPk(), {});
      await this.audit.log(actor, owner ? 'Customer added' : 'Customer added (waiting for approval)', this.label(c), null, {}, db);
      if (temp) await this.audit.log(actor, 'Temporary password created', this.label(c), null, {}, db);
      return { ...this.safe(c), temporaryPassword: temp?.password, temporaryUntil: temp?.until };
    });
  }

  /** The owner gives the customer a new temporary password (first sign-in or forgotten password, no SMS). The old one stops working. */
  async temporaryPassword(actor: Actor, id: string) {
    const c = await this.prisma.customer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Customer not found.');
    if (c.status === 'REJECTED') throw new BadRequestException('A rejected customer cannot sign in.');
    const temp = await this.auth.temporaryPassword();
    await this.prisma.customer.update({ where: { id }, data: temp.data });
    await this.auth.revokeAll('customer', id);
    await this.audit.log(actor, 'Temporary password created', this.label(c));
    return { temporaryPassword: temp.password, temporaryUntil: temp.until };
  }

  private async checkSalesPerson(id?: string | null) { if (id && !(await this.prisma.salesPerson.findUnique({ where: { id } }))) throw new BadRequestException('Pick the sales person from the list.'); }

  /** Copy the area's prices into the customer's own record, with any owner overrides. */
  private async copyAreaPrices(db: Db, actor: Actor, customerId: string, areaId: string, from: string, overrides: Record<string, number>) {
    const base = await this.pricing.areaPrices(areaId, from, db);
    const all = { ...base, ...overrides };
    for (const [productId, price] of Object.entries(all)) {
      if (!Number.isInteger(price) || price < 0) throw new BadRequestException('Prices are whole rupees, 0 or more.');
      await db.customerPrice.upsert({ where: { customerId_productId_effectiveFrom: { customerId, productId, effectiveFrom: toDbDate(from) } }, update: { price, setById: actor.id }, create: { customerId, productId, price, effectiveFrom: toDbDate(from), setById: actor.id, reason: 'Starting price' } });
    }
  }

  async approve(actor: Actor, id: string, d: ApproveInput) {
    const c = await this.prisma.customer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Customer not found.');
    if (c.status !== 'PENDING') throw new BadRequestException('Only customers waiting for approval can be approved.');
    if (!(await this.prisma.serviceArea.findUnique({ where: { id: d.areaId } }))) throw new BadRequestException('Pick the service area.');
    const today = todayPk();
    return this.prisma.$transaction(async (db) => {
      await this.copyAreaPrices(db, actor, c.id, d.areaId, today, d.prices || {});
      const ob = d.openingBottles ?? 0;
      if (!Number.isInteger(ob) || ob < 0) throw new BadRequestException('Bottles already with the customer must be 0 or more.');
      if (ob > 0) await db.bottleMove.create({ data: { customerId: c.id, postingDate: toDbDate(today), kind: 'opening', qty: ob, createdById: actor.id, note: ob + ' × 19L with the customer when the account opened' } });
      return this.setStatus(db, actor, c, 'ACTIVE', null, 'Customer approved', {
        area: { connect: { id: d.areaId } }, creditLimit: d.creditLimit ?? c.creditLimit, overpayLimit: d.overpayLimit ?? c.overpayLimit,
        commercial: d.commercial ?? c.commercial, payStyle: d.payStyle ?? c.payStyle, approvedOn: toDbDate(today), approvedById: actor.id, openingBottles: d.openingBottles ?? 0,
      });
    });
  }

  async reject(actor: Actor, id: string, reason: string) {
    const c = await this.need(id, ['PENDING']);
    return this.prisma.$transaction((db) => this.setStatus(db, actor, c, 'REJECTED', reason, 'Customer rejected'));
  }

  /** Owner sends a rejected sign-up back to approval (area, prices, limits are reviewed again). */
  async reviewAgain(actor: Actor, id: string) {
    const c = await this.need(id, ['REJECTED']);
    return this.prisma.$transaction((db) => this.setStatus(db, actor, c, 'PENDING', 'Sent back for approval', 'Rejected customer sent back for approval'));
  }

  async requestDeactivation(actor: Actor, id: string, reason: string) {
    const c = await this.need(id, ['ACTIVE']);
    await mayActOn(this.prisma, actor, id);
    return this.prisma.$transaction((db) => this.setStatus(db, actor, c, 'DEACTIVATION_REQUESTED', reason, 'Deactivation requested'));
  }

  async deactivate(actor: Actor, id: string, reason: string | null) {
    const c = await this.need(id, ['ACTIVE', 'DEACTIVATION_REQUESTED']);
    return this.prisma.$transaction((db) => this.setStatus(db, actor, c, 'DEACTIVATED', reason, 'Customer deactivated'));
  }

  async keepActive(actor: Actor, id: string) {
    const c = await this.need(id, ['DEACTIVATION_REQUESTED']);
    return this.prisma.$transaction((db) => this.setStatus(db, actor, c, 'ACTIVE', 'Deactivation declined', 'Deactivation declined'));
  }

  async reactivate(actor: Actor, id: string) {
    const c = await this.need(id, ['DEACTIVATED']);
    return this.prisma.$transaction((db) => this.setStatus(db, actor, c, 'ACTIVE', 'Reactivated', 'Customer reactivated'));
  }

  private async need(id: string, allowed: CustomerStatus[]) {
    const c = await this.prisma.customer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Customer not found.');
    if (!allowed.includes(c.status)) throw new BadRequestException(`Not possible while the customer is ${c.status.toLowerCase().replace('_', ' ')}.`);
    return c;
  }

  async update(actor: Actor, id: string, d: Partial<{ name: string; phone: string; address: string; areaId: string; idn: string; creditLimit: number; overpayLimit: number; commercial: boolean; payStyle: string; pinLat: number; pinLng: number; salesPersonId: string | null }>) {
    const before = await this.prisma.customer.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Customer not found.');
    if (d.areaId && !(await this.prisma.serviceArea.findUnique({ where: { id: d.areaId } }))) throw new BadRequestException('Unknown service area.');
    await this.checkSalesPerson(d.salesPersonId);
    const phone = d.phone == null ? undefined : normalizePhone(d.phone), moved = !!phone && phone !== before.phone;
    if (moved && (await this.prisma.customer.findUnique({ where: { phone } }))) throw new ConflictException('This mobile number is already registered.');
    const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
    const data = { name: d.name?.trim(), phone, address: text(d.address), areaId: d.areaId ?? undefined, idn: text(d.idn), creditLimit: d.creditLimit ?? undefined, overpayLimit: d.overpayLimit ?? undefined, commercial: d.commercial ?? undefined, payStyle: d.payStyle ?? undefined, salesPersonId: d.salesPersonId, pinLat: d.pinLat, pinLng: d.pinLng, pinSource: d.pinLat != null ? 'owner' : undefined };
    await this.prisma.$transaction(async (db) => {
      const c = await db.customer.update({ where: { id }, data });
      if (d.name) await this.accounts.ensureCustomerAccount(c, db);
      if (moved) await this.auth.dropCodes('customer', before.phone, db);
      const keys = (Object.keys(data) as (keyof typeof data)[]).filter((k) => data[k] !== undefined && String(before[k] ?? '') !== String(c[k] ?? ''));
      const pick = (x: typeof c) => Object.fromEntries(keys.map((k) => [k, x[k] == null || typeof x[k] !== 'object' ? x[k] : Number(x[k])]));
      await this.audit.log(actor, 'Customer changed', this.label(c), null, { before: pick(before), after: pick(c) }, db);
    });
    if (moved) await this.auth.revokeAll('customer', id);
    return this.get(actor, id);
  }

  async setPrices(actor: Actor, id: string, effectiveFrom: string, prices: Record<string, number>, reason: string) {
    await this.prisma.customer.findUniqueOrThrow({ where: { id } });
    await this.pricing.checkSet(effectiveFrom, prices);
    if (String(reason || '').trim().length < 5) throw new BadRequestException('Write the reason (a few words).');
    await this.prisma.$transaction(async (db) => {
      for (const [productId, price] of Object.entries(prices)) {
        await db.customerPrice.upsert({ where: { customerId_productId_effectiveFrom: { customerId: id, productId, effectiveFrom: toDbDate(effectiveFrom) } }, update: { price, setById: actor.id, reason }, create: { customerId: id, productId, price, effectiveFrom: toDbDate(effectiveFrom), setById: actor.id, reason } });
      }
      const c = await db.customer.findUniqueOrThrow({ where: { id } });
      await this.audit.log(actor, 'Customer prices changed', `${this.label(c)} from ${effectiveFrom}`, reason, prices, db);
    });
    return this.priceHistory(id);
  }

  async priceHistory(id: string) {
    return { current: await this.pricing.customerPrices(id), history: this.pricing.history(await this.prisma.customerPrice.findMany({ where: { customerId: id } })) };
  }

  async discounts(id: string) {
    const rows = await this.prisma.customerDiscount.findMany({ where: { customerId: id } });
    return { current: await this.pricing.customerDiscounts(id), history: this.pricing.history(rows.map((r) => ({ ...r, price: r.amount }))) };
  }

  /** What the customer gets off the branch's counter price per refill, from a date. */
  async setDiscounts(actor: Actor, id: string, effectiveFrom: string, amounts: Record<string, number>, reason: string) {
    const c = await this.prisma.customer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Customer not found.');
    await this.pricing.checkSet(effectiveFrom, amounts);
    const refills = (await this.prisma.product.findMany({ where: { kind: { in: ['BOTTLE', 'OPEN_WATER'] } } })).map((p) => p.id);
    if (Object.keys(amounts).some((k) => !refills.includes(k))) throw new BadRequestException('Discounts are for refills at the branch only.');
    if (String(reason || '').trim().length < 5) throw new BadRequestException('Write the reason (a few words).');
    await this.prisma.$transaction(async (db) => {
      for (const [productId, amount] of Object.entries(amounts)) await db.customerDiscount.upsert({ where: { customerId_productId_effectiveFrom: { customerId: id, productId, effectiveFrom: toDbDate(effectiveFrom) } }, update: { amount, setById: actor.id }, create: { customerId: id, productId, amount, effectiveFrom: toDbDate(effectiveFrom), setById: actor.id } });
      await this.audit.log(actor, 'Branch discount changed', `${this.label(c)} from ${effectiveFrom}`, reason, amounts, db);
    });
    return this.discounts(id);
  }

  /** Water statement (customer account). */
  statement(actor: Actor, id: string, from?: string, to?: string) {
    if (actor.kind === 'customer' && actor.id !== id) throw new ForbiddenException();
    return this.ledger.ledger(actor.kind === 'customer' ? actor : { ...actor, role: actor.role === 'OWNER' ? 'OWNER' : actor.role }, 'ar:' + id, from, to);
  }
}
