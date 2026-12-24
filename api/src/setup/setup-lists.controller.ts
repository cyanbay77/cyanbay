import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { todayPk, toDbDate } from '../common/dates';
import { AuditService } from '../audit/audit.service';
import { AccountsService, SYSTEM_ACCOUNTS } from '../ledger/accounts.service';
import { DeliveriesService } from '../deliveries/deliveries.service';

class NameDto { @IsString() @MinLength(2) name: string; }
class NameActiveDto { @IsOptional() @IsString() @MinLength(2) name?: string; @IsOptional() @IsBoolean() active?: boolean; }
class RiderRulesDto { @IsInt() @Min(0) noQrCashLimit: number; }

/** Posted by the app itself (count differences, customer adjustments, stock bought): they can be renamed but never switched off. */
const AUTOMATIC = ['exp:shortage', 'exp:adjust', 'exp:stock'];

/** The owner's lists in Setup: expense categories, sales people, rider rules and the data check. */
@ApiTags('setup') @ApiBearerAuth()
@Controller('setup')
export class SetupListsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private accounts: AccountsService, private deliveries: DeliveriesService) {}

  // ---------------------------------------------------------------- expense categories
  @Get('expense-categories') @Roles('OWNER')
  async categories() {
    const rows = await this.prisma.$queryRaw<{ code: string; name: string; active: boolean; entries: bigint; month: bigint; total: bigint }[]>`
      SELECT a.code, a.name, a.active, COUNT(l.id) AS entries, COALESCE(SUM(l.debit - l.credit), 0)::bigint AS total,
             COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.posting_date >= ${toDbDate(todayPk().slice(0, 8) + '01')}), 0)::bigint AS month
        FROM accounts a LEFT JOIN transaction_lines l ON l.account_id = a.id WHERE a.code LIKE 'exp:%' GROUP BY a.id ORDER BY a.name`;
    return rows.map((r) => ({ id: r.code.slice(4), code: r.code, name: r.name, active: r.active, entries: Number(r.entries), spentThisMonth: Number(r.month), spentTotal: Number(r.total), automatic: AUTOMATIC.includes(r.code), canDelete: !Number(r.entries) && !SYSTEM_ACCOUNTS.some((s) => s.code === r.code) }));
  }

  private async sameName(name: string, exceptCode?: string) {
    if (await this.prisma.account.findFirst({ where: { code: { startsWith: 'exp:', not: exceptCode }, name: { equals: name, mode: 'insensitive' } } })) throw new BadRequestException(`There is already a category called ${name}.`);
  }

  @Post('expense-categories') @Roles('OWNER')
  async addCategory(@CurrentActor() a: Actor, @Body() d: NameDto) {
    const name = d.name.trim(), base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'category';
    await this.sameName(name);
    let code = 'exp:' + base;
    for (let n = 2; await this.prisma.account.findUnique({ where: { code } }); n++) code = `exp:${base}-${n}`;
    await this.prisma.$transaction(async (db) => { await db.account.create({ data: { code, name, type: 'EXPENSE' } }); await this.audit.log(a, 'Expense category added', name, null, { code }, db); });
    return this.categories();
  }

  private async category(id: string) {
    const c = await this.prisma.account.findUnique({ where: { code: 'exp:' + id } });
    if (!c) throw new NotFoundException('Category not found.');
    return c;
  }

  /** Renaming changes the name on past expenses too; they stay in this category. */
  @Patch('expense-categories/:id') @Roles('OWNER')
  async editCategory(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: NameActiveDto) {
    const c = await this.category(id), name = d.name?.trim();
    if (d.active === false && AUTOMATIC.includes(c.code)) throw new BadRequestException(`${c.name} is used by the app itself, so it stays on.`);
    if (name && name !== c.name) await this.sameName(name, c.code);
    await this.prisma.$transaction(async (db) => { await db.account.update({ where: { id: c.id }, data: { name, active: d.active } }); await this.audit.log(a, 'Expense category changed', c.name, null, { ...d }, db); });
    return this.categories();
  }

  @Delete('expense-categories/:id') @Roles('OWNER')
  async removeCategory(@CurrentActor() a: Actor, @Param('id') id: string) {
    const c = await this.category(id);
    if (SYSTEM_ACCOUNTS.some((s) => s.code === c.code)) throw new BadRequestException(`${c.name} came with the app. Switch it off instead.`);
    if (await this.prisma.transactionLine.count({ where: { accountId: c.id } })) throw new BadRequestException(`${c.name} has expenses in it. Switch it off instead; they keep their category.`);
    await this.prisma.$transaction(async (db) => { await db.account.delete({ where: { id: c.id } }); await this.audit.log(a, 'Expense category deleted', c.name, null, {}, db); });
    return this.categories();
  }

  // ---------------------------------------------------------------- sales people
  @Get('sales-people') @Roles('OWNER', 'ADMIN')
  async salesPeople() { return (await this.prisma.salesPerson.findMany({ include: { _count: { select: { customers: true } } }, orderBy: { name: 'asc' } })).map((s) => ({ id: s.id, name: s.name, active: s.active, customers: s._count.customers })); }

  private async samePerson(name: string, exceptId?: string) {
    if (await this.prisma.salesPerson.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, id: { not: exceptId } } })) throw new BadRequestException(`${name} is already in the list.`);
  }

  @Post('sales-people') @Roles('OWNER')
  async addSalesPerson(@CurrentActor() a: Actor, @Body() d: NameDto) {
    const name = d.name.trim();
    await this.samePerson(name);
    await this.prisma.$transaction(async (db) => { await db.salesPerson.create({ data: { name } }); await this.audit.log(a, 'Sales person added', name, null, {}, db); });
    return this.salesPeople();
  }

  @Patch('sales-people/:id') @Roles('OWNER')
  async editSalesPerson(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() d: NameActiveDto) {
    const s = await this.prisma.salesPerson.findUnique({ where: { id } }), name = d.name?.trim();
    if (!s) throw new NotFoundException('Sales person not found.');
    if (name) await this.samePerson(name, id);
    await this.prisma.$transaction(async (db) => { await db.salesPerson.update({ where: { id }, data: { name, active: d.active } }); await this.audit.log(a, 'Sales person changed', s.name, null, { ...d }, db); });
    return this.salesPeople();
  }

  @Delete('sales-people/:id') @Roles('OWNER')
  async removeSalesPerson(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string) {
    const s = await this.prisma.salesPerson.findUnique({ where: { id }, include: { _count: { select: { customers: true } } } });
    if (!s) throw new NotFoundException('Sales person not found.');
    if (s._count.customers) throw new BadRequestException(`${s.name} has ${s._count.customers} customer${s._count.customers > 1 ? 's' : ''}. Switch them off instead.`);
    await this.prisma.$transaction(async (db) => { await db.salesPerson.delete({ where: { id } }); await this.audit.log(a, 'Sales person deleted', s.name, null, {}, db); });
    return this.salesPeople();
  }

  // ---------------------------------------------------------------- rider entries
  @Get('rider-rules') @Roles('OWNER', 'ADMIN') riderRules() { return this.deliveries.riderRules(); }
  @Put('rider-rules') @Roles('OWNER') setRiderRules(@CurrentActor() a: Actor, @Body() d: RiderRulesDto) { return this.deliveries.setRiderRules(a, d); }

  // ---------------------------------------------------------------- products that were never used can be deleted
  @Delete('products/:id') @Roles('OWNER')
  async removeProduct(@CurrentActor() a: Actor, @Param('id') id: string) {
    const p = await this.prisma.product.findUnique({ where: { id }, include: { _count: { select: { areaPrices: true, branchPrices: true, customerPrices: true, discounts: true, stockMoves: true } } } });
    if (!p) throw new NotFoundException('Product not found.');
    if (BUILT_IN.includes(id)) throw new BadRequestException(`${p.name} came with the app. Switch it off instead.`);
    const sold = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM transactions WHERE data->'items' @> ${JSON.stringify([{ productId: id }])}::jsonb`;
    const rule = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM loyalty_rules WHERE jsonb_exists(points, ${id})`;
    if (Number(sold[0].n) || Number(rule[0].n) || Object.values(p._count).some(Boolean)) throw new BadRequestException(`${p.name} already has prices, stock, points or sales. Switch it off instead.`);
    await this.prisma.$transaction(async (db) => { await db.product.delete({ where: { id } }); await this.audit.log(a, 'Product deleted', `${p.id} · ${p.name}`, null, {}, db); });
    return { id };
  }

  // ---------------------------------------------------------------- data
  /** What is stored, and whether anything is missing. */
  @Get('data') @Roles('OWNER')
  async data() {
    const [customers, active, transactions, staff, handovers, audit, first, unbalanced] = await Promise.all([
      this.prisma.customer.count(), this.prisma.customer.count({ where: { status: 'ACTIVE' } }), this.prisma.transaction.count(), this.prisma.user.count({ where: { active: true } }), this.prisma.handover.count(), this.prisma.auditLog.count(),
      this.prisma.transaction.aggregate({ _min: { postingDate: true }, _max: { postingDate: true } }),
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM (SELECT transaction_id FROM transaction_lines GROUP BY transaction_id HAVING SUM(debit) <> SUM(credit)) x`,
    ]);
    const missing = await this.missing();
    return {
      counts: { customers, activeCustomers: active, transactions, staff, handovers, auditEntries: audit }, firstEntry: first._min.postingDate?.toISOString().slice(0, 10) ?? null, lastEntry: first._max.postingDate?.toISOString().slice(0, 10) ?? null,
      checks: [
        { key: 'balance', label: 'Every entry balances (debits equal credits)', count: Number(unbalanced[0].n), repairable: false },
        { key: 'customers', label: 'Every customer has a water and a deposit account', count: missing.customers.length, repairable: true },
        { key: 'staff', label: 'Everyone who handles cash has a cash account', count: missing.staff.length, repairable: true },
        { key: 'system', label: 'All company accounts are there', count: missing.system.length, repairable: true },
      ],
    };
  }

  private async missing() {
    const codes = new Set((await this.prisma.account.findMany({ select: { code: true } })).map((x) => x.code));
    const [customers, staff] = await Promise.all([this.prisma.customer.findMany({ select: { id: true, name: true, number: true } }), this.prisma.user.findMany({ where: { active: true, role: { not: 'ACCOUNTANT' } } })]);
    return { customers: customers.filter((c) => !codes.has('ar:' + c.id) || !codes.has('dep:' + c.id)), staff: staff.filter((u) => !codes.has('cash:' + u.id)), system: SYSTEM_ACCOUNTS.filter((s) => !codes.has(s.code)) };
  }

  /** Creates the accounts that are missing. It never changes or deletes an entry. */
  @Post('data/repair') @Roles('OWNER')
  async repair(@CurrentActor() a: Actor) {
    const m = await this.missing(), n = m.customers.length + m.staff.length + m.system.length;
    if (n) await this.prisma.$transaction(async (db) => {
      if (m.system.length) await this.accounts.ensureSystemAccounts(db);
      for (const u of m.staff) await this.accounts.ensureCashAccount(u, db);
      for (const c of m.customers) await this.accounts.ensureCustomerAccount(c, db);
      await this.audit.log(a, 'Data repaired', `${n} missing account${n > 1 ? 's' : ''} created`, null, {}, db);
    });
    return { repaired: n, ...(await this.data()) };
  }
}

/** Codes the app itself uses. */
export const BUILT_IN = ['R19', 'R13', 'OPEN', 'OFF', 'DEP', 'B19', 'B13', 'CAP'];
