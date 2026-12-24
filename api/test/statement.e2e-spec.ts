// Combined statement (water bill + deposit in one table) end to end: real rider visits through the API, then
// GET /customers/:id/statement/combined. Needs the test database: npm run test:e2e -- statement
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

describe('Combined statement: water bill and deposit, at most two rows per transaction', () => {
  let app: INestApplication;
  let http: any;
  let prisma: PrismaService;
  const today = todayPk();
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok = { owner: '', rider: '' };
  let cust = '';

  async function staff(phone: string, name: string, role: any, branchId: string | null = 'MC') {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false, active: true }, create: { phone, name, role, branchId, passwordHash: hash, mustSetPassword: false } });
    await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + name, type: 'ASSET', userId: u.id } });
    const r = await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200);
    return { token: r.body.accessToken as string, id: u.id };
  }
  const balance = async (code: string) => {
    const a = await prisma.transactionLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } });
    return (a._sum.debit ?? 0) - (a._sum.credit ?? 0);
  };
  const combined = async (q: Record<string, string> = {}) => (await http.get(`/customers/${cust}/statement/combined`).query(q).set(auth(tok.owner)).expect(200)).body;
  const pick = (rows: any[]) => rows.map((r) => [r.part, r.water, r.deposit, r.sum]);

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication());
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    tok.owner = (await staff('03000000000', 'Owner', 'OWNER', null)).token;
    const rider = await staff('03207778888', 'Rider Statement', 'RIDER');
    tok.rider = rider.token;
    await http.post('/setup/areas').set(auth(tok.owner)).send({ id: 'S', name: 'Statement area', branchId: 'MC', riderId: rider.id, deliveryDays: [0, 1, 2, 3, 4, 5, 6] }).expect(201);
    await http.post('/setup/areas/S/prices').set(auth(tok.owner)).send({ effectiveFrom: today, prices: { R19: 150, R13: 110, OFF: 50, DEP: 1000 } }).expect(201);
    const c = await http.post('/customers').set(auth(tok.owner)).send({ name: 'Statement Test', phone: '03459990000', areaId: 'S' }).expect(201);
    cust = c.body.id;
    // 1 bottle when the account was set up (a move with no transaction)
    await prisma.bottleMove.create({ data: { customerId: cust, postingDate: toDbDate(today), kind: 'opening', qty: 1 } });
  });
  afterAll(async () => app && app.close());

  it('bottles at opening: one charge row with only the deposit', async () => {
    const s = await combined();
    expect(pick(s.rows)).toEqual([['charge', null, 1000, 1000]]);
    expect(s.rows[0].txId).toBeNull();
    expect(s.closing).toEqual({ water: 0, deposit: 1000, total: 1000 });
  });

  it('delivery with bottles left and cash for water and deposit: exactly two rows', async () => {
    // 2 × 19L at 150 = 300, 1 empty back → 1 more bottle (+1000 deposit needed); cash 1000 → 300 water, 700 deposit
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'st-1', customerId: cust, items: [{ productId: 'R19', qty: 2 }], empties19: 1, cash: 1000 }).expect(201);
    const s = await combined();
    const visit = s.rows.filter((x: any) => x.ref === r.body.ref);
    expect(pick(visit)).toEqual([
      ['charge', 300, 1000, 1300],
      ['cash', -300, -700, -1000],
    ]);
    expect(visit[0]).toMatchObject({ type: 'sale', bottlesChange: 1, moveKinds: ['delivery'] });
    expect(visit[1]).toMatchObject({ type: 'sale', method: 'cash', bottlesChange: null });
  });

  it('cash only: one cash row with the deposit part and the advance on the water bill', async () => {
    // deposit due is 1300; 2000 cash → 1300 deposit, 700 water advance
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'st-2', customerId: cust, cash: 2000 }).expect(201);
    const s = await combined();
    expect(pick(s.rows.filter((x: any) => x.ref === r.body.ref))).toEqual([['cash', -700, -1300, -2000]]);
  });

  it('more empties than filled: nothing until approved', async () => {
    await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'st-3', customerId: cust, empties19: 1 }).expect(201);
    expect((await combined()).rows).toHaveLength(4); // opening + 2 rows + 1 row
  });

  it('closing matches the water bill and deposit due, and the last running balance', async () => {
    const s = await combined();
    const water = await balance('ar:' + cust), due = (await app.get(BottlesService).summary(cust)).due;
    expect(s.closing).toEqual({ water, deposit: due, total: water + due });
    expect(s.rows[s.rows.length - 1].balance).toBe(s.closing.total);
    expect(s.opening.total + s.rows.reduce((a: number, x: any) => a + x.sum, 0)).toBe(s.closing.total);
  });

  it('a range with nothing in it: no rows, opening = closing', async () => {
    const s = await combined({ from: yesterday, to: yesterday });
    expect(s.rows).toEqual([]);
    expect(s.opening).toEqual(s.closing);
    expect(s.closing.total).toBe(0);
  });

  it('from today: the opening is what was owed before today', async () => {
    const s = await combined({ from: today });
    expect(s.opening.total).toBe(0);
    expect(s.rows).toHaveLength(4);
  });

  it('checks dates and who may read it', async () => {
    await http.get(`/customers/${cust}/statement/combined`).query({ from: 'yesterday' }).set(auth(tok.owner)).expect(400);
    await http.get(`/customers/${cust}/statement/combined`).query({ from: today, to: yesterday }).set(auth(tok.owner)).expect(400);
    await http.get(`/customers/${cust}/statement/combined`).set(auth(tok.rider)).expect(403);
  });
});
