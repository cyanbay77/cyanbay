// Phase 5 end-to-end tests: water sold, meter check, P&L, cash flow, balances, areas, segments, month-end, map, points-expiry alert.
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
import { LoyaltyService } from '../src/loyalty/loyalty.service';
import { todayPk, toDbDate } from '../src/common/dates';

describe('Phase 5: reports', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const today = todayPk(); const month = today.slice(0, 7);
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok: Record<string, string> = {}; const ids: Record<string, string> = {};
  async function staff(key: string, phone: string, role: any, branchId = 'MC') {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false }, create: { phone, name: key, role, branchId, passwordHash: hash, mustSetPassword: false } });
    if (role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + key, type: 'ASSET', userId: u.id, branchId } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken; ids[key] = u.id;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    await staff('owner', '03000000000', 'OWNER', 'MB'); await staff('admin', '03001112222', 'ADMIN'); await staff('rider', '03301112222', 'RIDER'); await staff('rep', '03307778888', 'BRANCH_REP');
    await http.patch('/setup/areas/A').set(auth(tok.owner)).send({ riderId: ids.rider, deliveryDays: [0, 1, 2, 3, 4, 5, 6] }).expect(200);
    ids.cust = (await http.post('/customers').set(auth(tok.owner)).send({ name: 'Report User', phone: '03471112222', areaId: 'A' }).expect(201)).body.id;
    await prisma.customer.update({ where: { id: ids.cust }, data: { pinLat: 31.5, pinLng: 74.3 } });
    // 4 × 19L at 150 = 600, PKR 400 cash → water bill 200 owed; 4 bottles out → deposit 4,000 needed
    await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: ids.cust, items: [{ productId: 'R19', qty: 4 }], cash: 400 }).expect(201);
    // walk-in: 10 L open water at the counter price 5 = 50 cash
    await http.post('/branch/counter-sales').set(auth(tok.rep)).send({ items: [{ productId: 'OPEN', qty: 10 }], cash: 50 }).expect(201);
    await http.post('/expenses').set(auth(tok.admin)).send({ amount: 500, category: 'exp:fuel', note: 'Bike fuel' }).expect(201);
  });
  afterAll(async () => app && app.close());

  it('water sold: bottles, litres and revenue by channel and branch; admin sees the same', async () => {
    const w = (await http.get(`/reports/water?from=${today}&to=${today}`).set(auth(tok.owner)).expect(200)).body;
    expect(w.total).toMatchObject({ r19: 4, openL: 10, litres: 86, revenue: 650 });
    expect(w.channels.find((c: any) => c.channel === 'Delivery')).toMatchObject({ r19: 4, revenue: 600 });
    expect(w.channels.find((c: any) => c.channel === 'Counter')).toMatchObject({ openL: 10, revenue: 50 });
    expect(w.branches.find((b: any) => b.branchId === 'MC').litres).toBe(86);
    expect(w.branches.map((b: any) => b.branchId)).toContain('MB');
    const wa = (await http.get(`/reports/water?from=${today}&to=${today}`).set(auth(tok.admin)).expect(200)).body;
    expect(wa.branches).toEqual(w.branches);
    await http.get('/reports/pnl?from=' + month + '&to=' + month).set(auth(tok.admin)).expect(200);
    await http.get('/reports/pnl?from=' + month + '&to=' + month).set(auth(tok.rider)).expect(403);
  });

  it('meter check: litres on the meter vs litres sold, flagged above the allowed loss', async () => {
    await http.post('/reports/meter').set(auth(tok.owner)).send({ branchId: 'MC', date: yesterday, reading: 1000 }).expect(201);
    await http.post('/reports/meter').set(auth(tok.rep)).send({ branchId: 'MC', reading: 900 }).expect(400); // lower than before
    await http.post('/reports/meter').set(auth(tok.rep)).send({ branchId: 'MC', date: yesterday, reading: 1100 }).expect(403); // rep: today only
    await http.post('/reports/meter').set(auth(tok.rep)).send({ branchId: 'MC', reading: 1100 }).expect(201);
    const w = (await http.get(`/reports/water?from=${today}&to=${today}`).set(auth(tok.owner)).expect(200)).body;
    expect(w.meter[0]).toMatchObject({ branchId: 'MC', metered: 100, sold: 86, diff: 14, pct: 14, flagged: true });
  });

  it('P&L and cash flow: a delivery paid in part counts as the customer paying, not as a sale for cash', async () => {
    const p = (await http.get(`/reports/pnl?from=${month}&to=${month}`).set(auth(tok.owner)).expect(200)).body;
    expect(p.revenue.find((r: any) => r.code === 'rev:bottles').total).toBe(600);
    expect(p.revenue.find((r: any) => r.code === 'rev:open').total).toBe(50);
    expect(p.expenses.find((r: any) => r.code === 'exp:fuel').total).toBe(500);
    expect(p.totals.netTotal).toBe(150);
    const c = (await http.get(`/reports/cashflow?to=${month}`).set(auth(tok.owner)).expect(200)).body;
    expect(c.months.length).toBe(12);
    const i = c.months.indexOf(month);
    const row = (label: string) => c.rows.find((r: any) => r.label.startsWith(label))?.values[i];
    expect(row('Customer payments: water bills')).toBe(400);
    expect(row('Walk-in sales')).toBe(50);
    expect(row('Fuel')).toBe(-500);
    expect(c.net[i]).toBe(-50);
    expect(c.closing[i]).toBe(c.opening[i] - 50);
  });

  it('balances and service areas: water owed, deposit due, total to pay', async () => {
    const b = (await http.get('/reports/balances').set(auth(tok.admin)).expect(200)).body;
    const r = b.rows.find((x: any) => x.id === ids.cust);
    expect(r).toMatchObject({ water: 200, bottles: 4, depositNeeded: 4000, depositPaid: 0, depositDue: 4000, totalToPay: 4200, overLimit: false, lastPayment: today });
    const a = (await http.get(`/reports/areas?from=${today}&to=${today}`).set(auth(tok.admin)).expect(200)).body;
    expect(a.rows.find((x: any) => x.id === 'A')).toMatchObject({ customers: 1, newCustomers: 1, r19: 4, bottlesWithCustomers: 4, owed: 200, depositDue: 4000 });
  });

  it('segments: new customer, then by bottles a month; owner changes the rules', async () => {
    const s = (await http.get('/reports/segments').set(auth(tok.admin)).expect(200)).body;
    expect(s.rows.find((x: any) => x.id === ids.cust).segment).toBe('New');
    const in60 = new Date(Date.parse(today + 'T00:00:00Z') + 40 * 864e5).toISOString().slice(0, 10);
    expect((await http.get('/reports/segments?asOf=' + in60).set(auth(tok.owner)).expect(200)).body.rows.find((x: any) => x.id === ids.cust)).toMatchObject({ segment: 'Slipping', daysSince: 40 });
    await http.put('/reports/segments/settings').set(auth(tok.admin)).send({ lostDays: 30 }).expect(403);
    await http.put('/reports/segments/settings').set(auth(tok.owner)).send({ slippingDays: 70 }).expect(400); // must be fewer than lost (60)
    await http.put('/reports/segments/settings').set(auth(tok.owner)).send({ newDays: 0, slippingDays: 10 }).expect(200);
    const s2 = (await http.get('/reports/segments').set(auth(tok.owner)).expect(200)).body;
    expect(s2.rows.find((x: any) => x.id === ids.cust)).toMatchObject({ segment: 'Occasional', last30: 4 });
  });

  it('month-end: open days and waiting items block; trial balance balances', async () => {
    const m = (await http.get('/reports/month-end?month=' + month).set(auth(tok.owner)).expect(200)).body;
    expect(m.ready).toBe(false);
    expect(m.checks.find((c: any) => c.key === 'closes').count).toBeGreaterThan(0);
    expect(m.trialBalance.balanced).toBe(true);
    expect(m.trialBalance.lines.find((l: any) => l.code === 'ar:*').debit).toBe(200);
    expect(m.pnl.totals.netTotal).toBe(150);
  });

  it('map: customers with a pin and today\'s stop status', async () => {
    const m = (await http.get('/reports/map').set(auth(tok.admin)).expect(200)).body;
    const p = m.pins.find((x: any) => x.id === ids.cust);
    expect(p).toMatchObject({ lat: 31.5, lng: 74.3, today: { kind: 'planned', status: 'delivered' } });
  });

  it('points: one "expire soon" alert a month ahead, never twice', async () => {
    const soon = new Date(Date.parse(today + 'T00:00:00Z') + 10 * 864e5).toISOString().slice(0, 10);
    await prisma.pointsEntry.create({ data: { customerId: ids.cust, kind: 'earn', pts: 7, date: toDbDate('2025-12-01'), expiresOn: toDbDate(soon) } });
    const l = app.get(LoyaltyService);
    expect((await l.notifyExpiring()).sent).toBe(1);
    expect((await l.notifyExpiring()).sent).toBe(0);
    const n = await prisma.notification.findMany({ where: { customerId: ids.cust, kind: 'points' } });
    expect(n.length).toBe(1);
    expect(n[0].text).toMatch(/^(7|11) loyalty points expire on /);
  });
});
