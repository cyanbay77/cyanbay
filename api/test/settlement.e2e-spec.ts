// End-to-end tests for water settlement on bottle returns, the day close overview and the JazzCash and bank statements.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://cyanbay:cyanbay@localhost:5432/cyanbay_test';
process.env.SMS_PROVIDER = 'console';
process.env.JWT_SECRET = 'test-secret';

import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { AppModule } from '../src/app.module';
import { resetDb } from './reset-db';
import { configure } from '../src/main';
import { PrismaService } from '../src/common/prisma.service';
import { BottlesService } from '../src/bottles/bottles.service';
import { todayPk, toDbDate } from '../src/common/dates';
import { addDays } from '../src/reports/reports.service';

describe('Water settlement, day close overview and statements', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService; let bottles: BottlesService;
  const today = todayPk(), yesterday = addDays(today, -1);
  const tok: Record<string, string> = {}, ids: Record<string, string> = {};
  const get = (who: string, path: string, code = 200) => http.get(path).set({ Authorization: 'Bearer ' + tok[who] }).expect(code).then((x: any) => x.body);
  const post = (who: string, path: string, body: object = {}, code = 201) => http.post(path).set({ Authorization: 'Bearer ' + tok[who] }).send(body).expect(code).then((x: any) => x.body);
  const balance = async (code: string) => { const a = await prisma.transactionLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };
  const journal = (debit: string, credit: string, n: number, postingDate = today) => post('owner', '/ledger/journal', { postingDate, reason: 'Test balance', lines: [{ account: debit, debit: n }, { account: credit, credit: n }] });
  const state = async (c: string) => ({ water: await balance('ar:' + c), due: (await bottles.summary(c)).due });
  const decide = (who: string, id: string, body: object, code = 201) => post(who, `/bottle-returns/${id}/decide`, body, code);
  const giveBack = async (customerId: string, qty: number) => (await prisma.bottleMove.create({ data: { customerId, postingDate: toDbDate(today), kind: 'return', qty: -qty, status: 'PENDING' } })).id;
  let n = 0;
  /** A customer with three bottles (deposit 1000 each, paid) who owes `water`. */
  async function customer(water: number, areaId = 'A') {
    const c = (await post('owner', '/customers', { name: 'Customer ' + ++n, phone: '0347111000' + n, areaId })).id;
    await prisma.bottleMove.create({ data: { customerId: c, postingDate: toDbDate(today), kind: 'rental', qty: 3, createdAt: new Date(Date.now() - 60000) } });
    await journal('equity', 'dep:' + c, 3000);
    if (water) await journal('ar:' + c, 'equity', water);
    return c;
  }
  async function staff(key: string, phone: string, role: any, branchId: string | null = 'MC') {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false, name: key }, create: { phone, name: key, role, branchId, passwordHash: hash, mustSetPassword: false } });
    if (role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + key, type: 'ASSET', userId: u.id, branchId } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken; ids[key] = u.id;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService); bottles = app.get(BottlesService);
    await staff('owner', '03000000000', 'OWNER', 'MB'); await staff('admin', '03001112222', 'ADMIN'); await staff('acct', '03005556666', 'ACCOUNTANT', null);
    await staff('rider', '03301112222', 'RIDER'); await staff('rep', '03307778888', 'BRANCH_REP');
  });
  afterAll(async () => app && app.close());

  it('the owner settles part of the water bill from the refundable deposit, never more than either', async () => {
    const c = await customer(1500), m = await giveBack(c, 2);
    expect((await get('owner', '/bottle-returns'))[0]).toMatchObject({ id: m, canSettle: true, preview: { settle: { max: 1500, amount: 0 } } });
    expect(await get('owner', `/bottle-returns/${m}/preview?qty=1&settle=5000`)).toMatchObject({ settle: { max: 1000, amount: 1000 }, waterAfter: 500, after: { due: 0 } });
    expect(await get('owner', `/bottle-returns/${m}/preview?qty=2&settle=1200`)).toMatchObject({ waterAfter: 300, after: { due: -800 } });

    // a refused settlement leaves the return undecided
    await decide('owner', m, { qty: 2, settleAmount: 1501 }, 400);
    await decide('owner', m, { qty: 0, reason: 'Not ours', settleAmount: 100 }, 400);
    expect((await prisma.bottleMove.findUniqueOrThrow({ where: { id: m } })).status).toBe('PENDING');

    const r = await decide('owner', m, { qty: 2, settleAmount: 1200 });
    expect(r.settlement).toMatchObject({ status: 'POSTED', dir: 'dep2water', amount: 1200, settlement: true });
    expect(await state(c)).toEqual({ water: 300, due: -800 });

    // deciding again replaces the settlement; the admin cannot undo it
    expect((await get('owner', `/bottle-returns/${m}/preview?qty=2`)).settle.max).toBe(1500);
    await decide('admin', m, { qty: 2 }, 403);
    await decide('owner', m, { qty: 2, settleAmount: 1500 });
    expect(await state(c)).toEqual({ water: 0, due: -500 });
    expect((await decide('owner', m, { qty: 2 })).settlement).toBeNull();
    expect(await state(c)).toEqual({ water: 1500, due: -2000 });
  });

  it('nothing can be settled when no water is owed', async () => {
    const m = await giveBack(await customer(0), 1);
    expect((await get('owner', `/bottle-returns/${m}/preview`)).settle.max).toBe(0);
    await decide('owner', m, { qty: 1, settleAmount: 100 }, 400);
  });

  it("the admin's settlement waits for the owner and is checked again on approval", async () => {
    const c = await customer(1500), m = await giveBack(c, 1), m2 = await giveBack(c, 1);
    const s = (await decide('admin', m, { qty: 1, settleAmount: 1000 })).settlement;
    expect(s.status).toBe('PENDING');
    expect(await state(c)).toEqual({ water: 1500, due: -1000 });
    // what is waiting is not offered a second time
    expect((await get('admin', `/bottle-returns/${m2}/preview`)).settle).toMatchObject({ max: 500, held: 1000 });
    await decide('admin', m2, { qty: 1, settleAmount: 600 }, 400);

    expect((await get('owner', '/balance-moves/pending'))[0]).toMatchObject({ id: s.id, settlement: true });
    await post('owner', `/balance-moves/${s.id}/approve`, { dir: 'water2dep' }, 400);
    await journal('equity', 'ar:' + c, 700); // the customer paid meanwhile
    await post('owner', `/balance-moves/${s.id}/approve`, {}, 400);
    await post('owner', `/balance-moves/${s.id}/approve`, { amount: 800 });
    expect(await state(c)).toEqual({ water: 0, due: -200 });
  });

  it("the admin cannot settle for a Master branch customer", async () => {
    await post('owner', '/setup/areas', { id: 'M', name: 'Master area', branchId: 'MB', deliveryDays: [1] });
    await post('owner', '/setup/areas/M/prices', { effectiveFrom: today, prices: { R19: 200, DEP: 1000 } });
    const m = await giveBack(await customer(500, 'M'), 1);
    expect((await get('admin', '/bottle-returns')).find((x: any) => x.id === m).canSettle).toBe(false);
    await decide('admin', m, { qty: 1, settleAmount: 500 }, 403);
  });

  it('statements carry the reference', async () => {
    await post('acct', '/bank-entries', { account: 'jazz', kind: 'receipt', amount: 2000, reference: 'TID 778', postingDate: yesterday });
    await post('acct', '/bank-entries', { account: 'jazz', kind: 'expense', amount: 300, category: 'exp:utilities', note: 'Internet' });
    await post('acct', '/bank-entries', { account: 'bank', kind: 'receipt', amount: 5000, reference: 'IBFT 55' });
    const j = await get('acct', `/ledger/accounts/jazz?from=${today}&to=${today}`);
    expect(j).toMatchObject({ opening: 2000, closing: 1700, rows: [{ credit: 300, reference: null }] });
    expect((await get('admin', `/ledger/accounts/jazz?from=${yesterday}&to=${today}`)).rows[1].reference).toBe('TID 778');
    expect((await get('owner', '/ledger/accounts/bank')).rows[0].reference).toBe('IBFT 55');
  });

  it('day close shows everyone, today and on a past day', async () => {
    await journal('cash:' + ids.rider, 'equity', 400, yesterday);
    await journal('cash:' + ids.rider, 'equity', 100);
    await post('owner', '/stock/purchases', { items: [{ productId: 'B19', qty: 10, cost: 0 }] });
    const tx = await prisma.transaction.findFirstOrThrow({ where: { postingDate: toDbDate(yesterday) } });
    await prisma.stockMove.create({ data: { transactionId: tx.id, holder: 'MB', productId: 'B19', qty: 4, postingDate: toDbDate(yesterday) } });

    const o = await get('owner', '/day-close/overview'), row = (e: any, k: string) => e.rows.find((r: any) => r.userId === ids[k] || r.code === k);
    expect(o.everyone.past).toBe(false);
    expect(row(o.everyone, 'owner')).toMatchObject({ stock: { B19: 14 }, close: { role: 'owner', mine: true, first: true } });
    expect(row(o.everyone, 'acct')).toMatchObject({ cash: null, close: { role: 'accountant', closed: false } });
    expect(row(o.everyone, 'rep').close.role).toBe('rep:' + ids.rep);
    expect(row(o.everyone, 'rider')).toMatchObject({ cash: 500, withAdmin: true, close: { role: 'admin' } });
    expect(o.everyone.total).toEqual((await get('owner', '/dashboard/figures')).total);
    expect(o.accounts.map((a: any) => a.expected)).toEqual([1700, 5000]);

    const a = await get('admin', '/day-close/overview');
    expect(a.accounts).toEqual([]); expect(row(a.everyone, 'bank').cash).toBe(5000);
    expect(await get('acct', '/day-close/overview')).toMatchObject({ accounts: [], everyone: null });

    const p = (await get('owner', '/day-close/overview?date=' + yesterday)).everyone;
    expect(p.past).toBe(true);
    expect(row(p, 'rider').cash).toBe(400); expect(row(p, 'jazz').cash).toBe(2000); expect(row(p, 'bank').cash).toBe(0);
    expect(row(p, 'owner').stock.B19).toBe(4); expect(p.total.cash).toBe(2400);
  });

  it('the owner may match JazzCash and bank; what he enters must match', async () => {
    expect((await post('owner', '/day-close', { date: today, counts: { cash: 0, jazz: 1600 } }, 400)).message).toMatch(/JazzCash is PKR 1700/);
    await post('owner', '/day-close', { date: today, counts: { cash: 0, jazz: 1700 } });
    expect((await get('owner', '/day-close/overview')).mine.counts).toEqual({ cash: 0, cashExpected: 0, accounts: { jazz: { name: 'JazzCash', expected: 1700, counted: 1700 } } });
    await post('owner', '/day-close', { date: yesterday, counts: { jazz: 2000, bank: 0 } });
    expect((await get('owner', '/day-close/overview?date=' + yesterday)).mine.counts.accounts.bank).toEqual({ name: 'Bank', expected: 0, counted: 0 });
    await post('acct', '/day-close', { date: today, counts: { jazz: 1700, bank: 5000 } });
    expect((await get('owner', '/day-close/overview')).everyone.rows.find((r: any) => r.userId === ids.acct).close).toMatchObject({ closed: true, last: { date: today }, counts: { accounts: { bank: { counted: 5000 } } } });
  });
});
