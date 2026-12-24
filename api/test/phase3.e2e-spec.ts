// Phase 3 end-to-end tests: balance moves, branch counter and rentals, expenses, JazzCash/bank, day-close checks, dashboard.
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
import { todayPk } from '../src/common/dates';

describe('Phase 3: management back office', () => {
  let app: INestApplication;
  let http: any;
  let prisma: PrismaService;
  const today = todayPk();
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const balance = async (code: string) => { const a = await prisma.transactionLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };

  async function staff(key: string, phone: string, name: string, role: any, branchId: string | null = 'MC') {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false }, create: { phone, name, role, branchId, passwordHash: hash, mustSetPassword: false } });
    if (role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + name, type: 'ASSET', userId: u.id } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken;
    ids[key] = u.id;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication());
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    await staff('owner', '03000000000', 'Owner', 'OWNER', null);
    await staff('admin', '03201112222', 'Admin', 'ADMIN');
    await staff('rep', '03203334444', 'Usman', 'BRANCH_REP');
    await staff('acct', '03205556666', 'Accountant', 'ACCOUNTANT', null);
    const c = await http.post('/customers').set(auth(tok.owner)).send({ name: 'Back Office', phone: '03461112222', areaId: 'A' }).expect(201);
    ids.cust = c.body.id;
  });
  afterAll(async () => app && app.close());

  it('counter: walk-in pays the counter price in full; an account customer is billed and cash is split', async () => {
    await http.post('/branch/counter-sales').set(auth(tok.rep)).send({ items: [{ productId: 'R19', qty: 2 }], cash: 100 }).expect(400);
    const w = await http.post('/branch/counter-sales').set(auth(tok.rep)).send({ items: [{ productId: 'R19', qty: 2 }], cash: 240 }).expect(201);
    expect(w.body.bill).toBe(240); // counter price 120
    const s = await http.post('/branch/counter-sales').set(auth(tok.rep)).send({ customerId: ids.cust, items: [{ productId: 'OPEN', qty: 10 }], cash: 0 }).expect(201);
    expect(s.body.bill).toBe(50);
    expect(await balance('ar:' + ids.cust)).toBe(50);
    expect(await balance('cash:' + ids.rep)).toBe(240);
    await http.post('/branch/counter-sales').set(auth(tok.admin)).send({ items: [{ productId: 'R19', qty: 1 }], cash: 120 }).expect(403);
  });

  it('rent out with deposit; a rental return waits for approval', async () => {
    const r = await http.post('/branch/rentals').set(auth(tok.rep)).send({ customerId: ids.cust, qty: 2, cash: 2000 }).expect(201);
    expect(r.body.depositNeeded).toBe(2000);
    expect(await app.get(BottlesService).summary(ids.cust)).toEqual({ bottles: 2, needed: 2000, paid: 2000, due: 0 });
    await http.post('/branch/rental-returns').set(auth(tok.rep)).send({ customerId: ids.cust, qty: 1 }).expect(201);
    expect((await app.get(BottlesService).summary(ids.cust)).bottles).toBe(2);
    const list = await http.get('/bottle-returns').set(auth(tok.admin)).expect(200);
    const m = list.body.find((x: any) => x.customer.id === ids.cust);
    expect(m.kind).toBe('return');
    expect(m.preview.carries).toBe(1000);
    await http.post(`/bottle-returns/${m.id}/decide`).set(auth(tok.admin)).send({ qty: 1 }).expect(201);
    expect(await app.get(BottlesService).summary(ids.cust)).toEqual({ bottles: 1, needed: 1000, paid: 2000, due: -1000 });
  });

  it('balance move: owner posts at once; overall balance is unchanged', async () => {
    const before = (await balance('ar:' + ids.cust)) + (await app.get(BottlesService).summary(ids.cust)).due;
    const p = await http.get('/balance-moves/preview').query({ customerId: ids.cust, dir: 'dep2water', amount: 500 }).set(auth(tok.owner)).expect(200);
    expect(p.body).toEqual({ water: 50, deposit: -1000, waterAfter: -450, depositAfter: -500, overall: -950 });
    const m = await http.post('/balance-moves').set(auth(tok.owner)).send({ customerId: ids.cust, dir: 'dep2water', amount: 500, reason: 'Use refundable deposit' }).expect(201);
    expect(m.body.status).toBe('POSTED');
    expect(await balance('ar:' + ids.cust)).toBe(-450);
    const after = (await balance('ar:' + ids.cust)) + (await app.get(BottlesService).summary(ids.cust)).due;
    expect(after).toBe(before);
    await http.post(`/balance-moves/${m.body.id}/change`).set(auth(tok.owner)).send({ amount: 300, reason: 'Corrected amount' }).expect(201);
    expect(await balance('ar:' + ids.cust)).toBe(-250);
    await http.post(`/balance-moves/${m.body.id}/cancel`).set(auth(tok.owner)).send({ reason: 'Not needed' }).expect(201);
    expect(await balance('ar:' + ids.cust)).toBe(50);
  });

  it('balance move by the admin waits for the owner, who can change it before approving', async () => {
    const m = await http.post('/balance-moves').set(auth(tok.admin)).send({ customerId: ids.cust, dir: 'dep2water', amount: 400, reason: 'Customer asked' }).expect(201);
    expect(m.body.status).toBe('PENDING');
    expect(await balance('ar:' + ids.cust)).toBe(50);
    await http.post(`/balance-moves/${m.body.id}/approve`).set(auth(tok.admin)).send({}).expect(403);
    const pend = await http.get('/balance-moves/pending').set(auth(tok.owner)).expect(200);
    expect(pend.body[0].preview.waterAfter).toBe(-350);
    await http.post(`/balance-moves/${m.body.id}/approve`).set(auth(tok.owner)).send({ amount: 300 }).expect(201);
    expect(await balance('ar:' + ids.cust)).toBe(-250);
    const m2 = await http.post('/balance-moves').set(auth(tok.admin)).send({ customerId: ids.cust, dir: 'water2dep', amount: 100, reason: 'Testing reject' }).expect(201);
    await http.post(`/balance-moves/${m2.body.id}/reject`).set(auth(tok.owner)).send({}).expect(400);
    await http.post(`/balance-moves/${m2.body.id}/reject`).set(auth(tok.owner)).send({ reason: 'Not agreed' }).expect(201);
  });

  it('cash expense and JazzCash/bank entries', async () => {
    const cats = await http.get('/expense-categories').set(auth(tok.rep)).expect(200);
    expect(cats.body.map((c: any) => c.code)).toContain('exp:fuel');
    await http.post('/expenses').set(auth(tok.rep)).send({ amount: 40, category: 'exp:fuel', note: 'Generator fuel' }).expect(201);
    expect(await balance('cash:' + ids.rep)).toBe(2200); // 240 walk-in + 2000 deposit − 40 fuel
    // customer pays 1000 by JazzCash: water bill is in advance (-250), deposit refundable → all advance
    const r = await http.post('/bank-entries').set(auth(tok.acct)).send({ account: 'jazz', kind: 'receipt', amount: 1000, customerId: ids.cust, reference: 'TID 123' }).expect(201);
    expect(r.body.split).toEqual({ water: 0, deposit: 0, advance: 1000 });
    await http.post('/bank-entries').set(auth(tok.acct)).send({ account: 'jazz', kind: 'expense', amount: 100, category: 'exp:utilities', note: 'Internet' }).expect(201);
    await http.post('/bank-entries').set(auth(tok.acct)).send({ account: 'jazz', kind: 'toOwner', amount: 500 }).expect(201);
    expect(await balance('jazz')).toBe(400);
    expect(await balance('cash:' + ids.owner)).toBe(500);
    await http.post('/bank-entries').set(auth(tok.rep)).send({ account: 'jazz', kind: 'receipt', amount: 1 }).expect(403);
  });

  it('accountant closes only when JazzCash and bank match the statements', async () => {
    const bad = await http.post('/day-close').set(auth(tok.acct)).send({ date: today, counts: { jazz: 450, bank: 0 } }).expect(400);
    expect(bad.body.message).toMatch(/JazzCash is PKR 400/);
    await http.post('/day-close').set(auth(tok.acct)).send({ date: today, counts: { jazz: 400, bank: 0 } }).expect(201);
  });

  it('branch rep closes with a cash count; a difference goes to the shortage register', async () => {
    await http.post('/day-close').set(auth(tok.rep)).send({ date: today }).expect(400);
    const info = (await http.get('/branch/close').set(auth(tok.rep)).expect(200)).body;
    await http.post('/day-close').set(auth(tok.rep)).send({ date: today, counts: { cash: 2190 } }).expect(400); // this branch has a water meter
    const r = await http.post('/day-close').set(auth(tok.rep)).send({ date: today, counts: { cash: 2190, meter: info.meter.open + info.meter.sold } }).expect(201);
    expect(r.body.shortage).toBe(-10);
    expect(await balance('cash:' + ids.rep)).toBe(2190);
    expect(await balance('exp:shortage')).toBe(10);
    // rep entries are now locked
    await http.post('/branch/counter-sales').set(auth(tok.rep)).send({ items: [{ productId: 'R19', qty: 1 }], cash: 120 }).expect(423);
  });

  it('dashboard: cash by person, approvals waiting, today', async () => {
    const d = await http.get('/dashboard').set(auth(tok.owner)).expect(200);
    expect(d.body.cash.find((x: any) => x.userId === ids.rep).cash).toBe(2190);
    expect(d.body.jazz).toBe(400);
    expect(d.body.approvals.total).toBeGreaterThanOrEqual(0);
    const da = await http.get('/dashboard').set(auth(tok.admin)).expect(200);
    expect(da.body.jazz).toBeUndefined(); // the admin does not see JazzCash and bank
    expect(da.body.cash.find((x: any) => x.role === 'OWNER')).toBeUndefined();
    const dc = await http.get('/dashboard').set(auth(tok.acct)).expect(200);
    expect(Object.keys(dc.body).sort()).toEqual(['bank', 'handovers', 'jazz', 'paymentNotices']);
  });
});
