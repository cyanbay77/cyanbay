// Phase 4 end-to-end tests: customer home, alerts and push, loyalty points, store, banners, payment notices, complaints.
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
import { NotifyService } from '../src/notify/notify.service';
import { LoyaltyService } from '../src/loyalty/loyalty.service';
import { todayPk, toDbDate } from '../src/common/dates';

describe('Phase 4: customer app', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const today = todayPk();
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok: Record<string, string> = {}; const ids: Record<string, string> = {};
  const balance = async (code: string) => { const a = await prisma.transactionLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };
  async function staff(key: string, phone: string, role: any) {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false }, create: { phone, name: key, role, branchId: 'MC', passwordHash: hash, mustSetPassword: false } });
    if (role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + key, type: 'ASSET', userId: u.id } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken; ids[key] = u.id;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    await staff('owner', '03000000000', 'OWNER'); await staff('rider', '03301112222', 'RIDER'); await staff('acct', '03303334444', 'ACCOUNTANT');
    await http.patch('/setup/areas/A').set(auth(tok.owner)).send({ riderId: ids.rider, deliveryDays: [0, 1, 2, 3, 4, 5, 6] }).expect(200);
    const c = await http.post('/customers').set(auth(tok.owner)).send({ name: 'App User', phone: '03471112222', areaId: 'A' }).expect(201);
    ids.cust = c.body.id;
    await prisma.customer.update({ where: { id: ids.cust }, data: { passwordHash: await argon2.hash('cust-123'), mustSetPassword: false } });
    tok.cust = (await http.post('/auth/customer/login').send({ phone: '03471112222', password: 'cust-123' }).expect(200)).body.accessToken;
  });
  afterAll(async () => app && app.close());

  it('delivery → alerts (delivery and payment lines), points earned, push sent to the registered phone', async () => {
    await http.post('/me/devices').set(auth(tok.cust)).send({ token: 'phone-token-1' }).expect(201);
    await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: ids.cust, items: [{ productId: 'R19', qty: 3 }], empties19: 3, cash: 200 }).expect(201);
    const a = await http.get('/me/alerts').set(auth(tok.cust)).expect(200);
    expect(a.body.map((x: any) => x.text)).toEqual(expect.arrayContaining(['Delivered: 3 × 19L · PKR 450', 'Paid PKR 200 cash to the rider']));
    expect((await http.get('/me/points').set(auth(tok.cust)).expect(200)).body.available).toBe(3);
    const n = await app.get(NotifyService).sweep();
    expect(n).toBeGreaterThanOrEqual(2);
    expect(app.get(NotifyService).sent.filter((s) => s.token === 'phone-token-1').length).toBeGreaterThanOrEqual(2);
  });

  it('home: total to pay = water bill + deposit due, latest 3 alerts, next delivery, banners for my area', async () => {
    await http.post('/banners').set(auth(tok.owner)).send({ title: 'Free bottle', message: 'Order 9, get the 10th free', type: 'offer', button: 'store', startDate: today, endDate: today, areaIds: [] }).expect(201);
    await http.post('/banners').set(auth(tok.owner)).send({ title: 'Area B only', message: 'x', type: 'notice', startDate: today, endDate: today, areaIds: ['B'] }).expect(201);
    const h = await http.get('/me/home').set(auth(tok.cust)).expect(200);
    expect(h.body.water).toBe(250);
    expect(h.body.totalToPay).toBe(250);
    expect(h.body.alerts.length).toBeLessThanOrEqual(3);
    expect(h.body.banners.map((b: any) => b.title)).toEqual(['Free bottle']);
    expect(h.body.nextDelivery).toBeTruthy(); // delivered today → next day
    expect(h.body.nextDelivery > today).toBe(true);
  });

  it('points: oldest batch expires first after 12 months', async () => {
    const c = await prisma.customer.create({ data: { name: 'Pts', phone: '03479990000', status: 'ACTIVE' } });
    await prisma.pointsEntry.createMany({ data: [
      { customerId: c.id, kind: 'earn', pts: 10, date: toDbDate('2025-01-10'), expiresOn: toDbDate('2026-01-10') },
      { customerId: c.id, kind: 'earn', pts: 5, date: toDbDate('2026-06-01'), expiresOn: toDbDate('2027-06-01') },
    ] });
    const w = await app.get(LoyaltyService).walk(c.id, '2026-02-01');
    expect(w.available).toBe(5);
    expect(w.lines.find((l) => l.kind === 'expire')!.pts).toBe(-10);
  });

  it('store: order with points holds them; cancel releases; cash order goes to the water bill on delivery', async () => {
    const pi = await http.post('/store/items').set(auth(tok.owner)).send({ name: 'Bottle stand', pay: 'points', points: 2 }).expect(201);
    const ci = await http.post('/store/items').set(auth(tok.owner)).send({ name: 'Dispenser', pay: 'cash', cashPrice: 1500 }).expect(201);
    await http.post('/me/store/orders').set(auth(tok.cust)).send({ itemId: pi.body.id, pay: 'cash' }).expect(400);
    const o = await http.post('/me/store/orders').set(auth(tok.cust)).send({ itemId: pi.body.id, pay: 'points' }).expect(201);
    expect(o.body.ref).toMatch(/^ORD-\d{5}$/);
    expect((await http.get('/me/points').set(auth(tok.cust))).body.available).toBe(1);
    await http.post(`/me/store/orders/${o.body.id}/cancel`).set(auth(tok.cust)).expect(201);
    expect((await http.get('/me/points').set(auth(tok.cust))).body.available).toBe(3);
    const o2 = await http.post('/me/store/orders').set(auth(tok.cust)).send({ itemId: ci.body.id, pay: 'cash' }).expect(201);
    expect(await balance('ar:' + ids.cust)).toBe(250); // nothing charged until delivery
    await http.post(`/store/orders/${o2.body.id}/deliver`).set(auth(tok.owner)).expect(201);
    expect(await balance('ar:' + ids.cust)).toBe(1750);
    expect(await balance('rev:store')).toBe(-1500);
    const mine = await http.get('/me/store/orders').set(auth(tok.cust)).expect(200);
    expect(mine.body.map((x: any) => x.label).sort()).toEqual(['Cancelled', 'Delivered']);
  });

  it('payment notice: the accountant confirms it into JazzCash with the split, or marks it not received', async () => {
    const n = await http.post('/me/payment-notices').set(auth(tok.cust)).send({ method: 'jazz', amount: 1000, reference: 'TID 555' }).expect(201);
    const list = await http.get('/payment-notices').set(auth(tok.acct)).expect(200);
    expect(list.body[0].customer.id).toBe(ids.cust);
    await http.post(`/payment-notices/${n.body.id}/confirm`).set(auth(tok.acct)).expect(201);
    expect(await balance('jazz')).toBe(1000);
    expect(await balance('ar:' + ids.cust)).toBe(750);
    const n2 = await http.post('/me/payment-notices').set(auth(tok.cust)).send({ method: 'bank', amount: 300 }).expect(201);
    await http.post(`/payment-notices/${n2.body.id}/not-received`).set(auth(tok.acct)).send({ note: 'Not in statement' }).expect(201);
    const a = await http.get('/me/alerts').set(auth(tok.cust)).expect(200);
    expect(a.body[0].text).toMatch(/was not received/);
  });

  it('complaints reach the owner/admin; closing notifies the customer', async () => {
    await http.post('/me/complaints').set(auth(tok.cust)).send({ text: 'Bottle was leaking' }).expect(201);
    const l = await http.get('/complaints').set(auth(tok.owner)).expect(200);
    await http.post(`/complaints/${l.body[0].id}/close`).set(auth(tok.owner)).send({ reply: 'Replaced the bottle' }).expect(201);
    expect((await http.get('/me/alerts').set(auth(tok.cust))).body[0].text).toBe('Your complaint was closed: Replaced the bottle');
  });

  it('off-day booking and cancellation appear in alerts', async () => {
    await http.patch('/setup/areas/A').set(auth(tok.owner)).send({ deliveryDays: [] }).expect(200);
    const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
    const b = await http.post('/me/offday').set(auth(tok.cust)).send({ forDate: tomorrow, qty: 1 }).expect(201);
    await http.post(`/me/offday/${b.body.id}/cancel`).set(auth(tok.cust)).expect(201);
    const t = (await http.get('/me/alerts').set(auth(tok.cust))).body.map((x: any) => x.text);
    expect(t[0]).toMatch(/cancelled by you/);
    expect(t[1]).toMatch(/Off-day delivery booked/);
  });
});
