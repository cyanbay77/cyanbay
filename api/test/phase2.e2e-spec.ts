// Phase 2 end-to-end tests: route, deliveries with the payment split, bottles and deposits, returns approval,
// no-QR sales, visits, handovers, off-day bookings.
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
import { OffDayService } from '../src/offday/offday.service';
import { DeliveriesService } from '../src/deliveries/deliveries.service';
import { todayPk, toDbDate } from '../src/common/dates';

describe('Phase 2: deliveries, bottles, deposits, handovers', () => {
  let app: INestApplication;
  let http: any;
  let prisma: PrismaService;
  const today = todayPk();
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok = { owner: '', admin: '', rider: '', cust: '' };
  const id = { rider: '', admin: '', cust: '', cust2: '' };

  async function staff(phone: string, name: string, role: any, branchId: string | null = 'MC') {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false, active: true }, create: { phone, name, role, branchId, passwordHash: hash, mustSetPassword: false } });
    await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + name, type: 'ASSET', userId: u.id } });
    const r = await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200);
    return { token: r.body.accessToken as string, id: u.id };
  }
  const bal = async (code: string) => (await app.get(PrismaService).transactionLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } }));
  const balance = async (code: string) => { const a = await bal(code); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication());
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    const o = await staff('03000000000', 'Owner', 'OWNER', null); tok.owner = o.token;
    const a = await staff('03101112222', 'Admin Two', 'ADMIN'); tok.admin = a.token; id.admin = a.id;
    const r = await staff('03103334444', 'Rider Two', 'RIDER'); tok.rider = r.token; id.rider = r.id;
    // area C: rider Two, delivers every day (so today is a delivery day)
    await http.post('/setup/areas').set(auth(tok.owner)).send({ id: 'C', name: 'Test area', branchId: 'MC', riderId: id.rider, deliveryDays: [0, 1, 2, 3, 4, 5, 6] }).expect(201);
    await http.post('/setup/areas/C/prices').set(auth(tok.owner)).send({ effectiveFrom: today, prices: { R19: 150, R13: 110, OFF: 50, DEP: 1000 } }).expect(201);
    // area D: no delivery days (every day is an off-day)
    await http.post('/setup/areas').set(auth(tok.owner)).send({ id: 'D', name: 'Off-day area', branchId: 'MC', riderId: id.rider, deliveryDays: [] }).expect(201);
    await http.post('/setup/areas/D/prices').set(auth(tok.owner)).send({ effectiveFrom: today, prices: { R19: 150, OFF: 50, DEP: 1000 } }).expect(201);
    const c = await http.post('/customers').set(auth(tok.owner)).send({ name: 'Delivery Test', phone: '03451112222', areaId: 'C' }).expect(201);
    id.cust = c.body.id;
    // customer already had 1 bottle when set up: owner adds it as an opening move
    await prisma.bottleMove.create({ data: { customerId: id.cust, postingDate: toDbDate(today), kind: 'opening', qty: 1 } });
  });
  afterAll(async () => app && app.close());

  it('route shows today\'s stop as pending', async () => {
    const r = await http.get('/rider/route').set(auth(tok.rider)).expect(200);
    const s = r.body.stops.find((x: any) => x.customer.id === id.cust);
    expect(s.status).toBe('pending');
    expect(s.kind).toBe('planned');
    expect(s.bottles).toBe(1);
    expect(s.depositDue).toBe(1000);
  });

  it('rider location: the owner and admin see his latest pin on the map', async () => {
    await http.post('/rider/location').set(auth(tok.rider)).send({ status: 'ON' }).expect(400);
    await http.post('/rider/location').set(auth(tok.owner)).send({ status: 'ON', lat: 24.86, lng: 67.01 }).expect(403);
    await http.patch('/customers/' + id.cust).set(auth(tok.owner)).send({ pinLat: 24.861, pinLng: 67.011 }).expect(200);
    await http.post('/rider/location').set(auth(tok.rider)).send({ status: 'ON', lat: 24.86, lng: 67.01, accuracy: 8.2 }).expect(201);
    await http.post('/rider/location').set(auth(tok.rider)).send({ status: 'ON', lat: 24.87, lng: 67.02, accuracy: 8.2 }).expect(201);
    const m = (await http.get('/reports/map').set(auth(tok.owner)).expect(200)).body;
    const r = m.riders.find((x: any) => x.id === id.rider);
    expect(r).toMatchObject({ name: 'Rider Two', status: 'ON', lat: 24.87, lng: 67.02 });
    expect(r.next).toBeUndefined();
    expect(m.staff).toBeUndefined();
    expect((await http.get('/reports/map').set(auth(tok.admin)).expect(200)).body.riders.find((x: any) => x.id === id.rider).status).toBe('ON');
    await http.post('/rider/location').set(auth(tok.rider)).send({ status: 'OFF' }).expect(201);
    expect((await http.get('/reports/map').set(auth(tok.owner)).expect(200)).body.riders.find((x: any) => x.id === id.rider)).toMatchObject({ status: 'OFF', lat: null, lng: null });
  });

  it('delivery: bill, then cash split water bill → deposit → advance', async () => {
    // 2 × 19L at 150 = 300; 1 empty back → 1 more bottle left; deposit needed 2 × 1000 = 2000; cash 1000
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'ph-1', customerId: id.cust, items: [{ productId: 'R19', qty: 2 }], empties19: 1, cash: 1000 }).expect(201);
    expect(r.body.bill).toBe(300);
    expect(r.body.split).toEqual({ water: 300, deposit: 700, advance: 0 });
    expect(await balance('ar:' + id.cust)).toBe(0);
    expect(await balance('dep:' + id.cust)).toBe(-700); // liability: 700 deposit paid
    expect(await balance('cash:' + id.rider)).toBe(1000);
    expect(await balance('rev:bottles')).toBe(-300);
    const s = await app.get(BottlesService).summary(id.cust);
    expect(s).toEqual({ bottles: 2, needed: 2000, paid: 700, due: 1300 });
  });

  it('a resend from the phone is ignored', async () => {
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'ph-1', customerId: id.cust, items: [{ productId: 'R19', qty: 2 }], empties19: 1, cash: 1000 }).expect(201);
    expect(r.body.duplicate).toBe(true);
    expect((await app.get(BottlesService).summary(id.cust)).bottles).toBe(2);
    expect(await balance('cash:' + id.rider)).toBe(1000);
  });

  it('payment only: deposit due first (water is settled), the rest is an advance', async () => {
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'ph-2', customerId: id.cust, cash: 2000 }).expect(201);
    expect(r.body.split).toEqual({ water: 0, deposit: 1300, advance: 700 });
    expect(await balance('ar:' + id.cust)).toBe(-700);
    expect((await app.get(BottlesService).summary(id.cust)).due).toBe(0);
  });

  it('rider cash: at most what is owed plus the extra allowed for the customer, as at the branch', async () => {
    const c = (await http.post('/customers').set(auth(tok.owner)).send({ name: 'Cash Limit', phone: '03453334444', areaId: 'C', overpayLimit: 2000 }).expect(201)).body;
    const seen = (await http.get('/customers/by-number/' + c.number).set(auth(tok.rider)).expect(200)).body;
    expect(seen.overpayLimit).toBe(2000);
    const stop = (await http.get('/rider/route').set(auth(tok.rider)).expect(200)).body.stops.find((x: any) => x.customer.id === c.id);
    expect(stop.customer).toMatchObject({ overpayLimit: 2000, prices: { R19: 150, DEP: 1000 } });
    // 2 × 19L = 300, one bottle more with him = 1,000 deposit, plus 2,000 extra
    const visit = { clientId: 'ph-most', customerId: c.id, items: [{ productId: 'R19', qty: 2 }], empties19: 1 };
    const no = await http.post('/deliveries').set(auth(tok.rider)).send({ ...visit, cash: 3301 }).expect(400);
    expect(no.body.message).toContain('At most PKR 3,300 can be taken');
    expect(await balance('ar:' + c.id)).toBe(0); // nothing was saved
    const ok = await http.post('/deliveries').set(auth(tok.rider)).send({ ...visit, cash: 3300 }).expect(201);
    expect(ok.body.split).toEqual({ water: 300, deposit: 1000, advance: 2000 });
    // a resend of the accepted entry is still ignored; an advance does not lower the limit
    expect((await http.post('/deliveries').set(auth(tok.rider)).send({ ...visit, cash: 3300 }).expect(201)).body.duplicate).toBe(true);
    await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: c.id, cash: 2001 }).expect(400);
  });

  it('route now shows the stop as delivered', async () => {
    const r = await http.get('/rider/route').set(auth(tok.rider)).expect(200);
    expect(r.body.stops.find((x: any) => x.customer.id === id.cust).status).toBe('delivered');
  });

  let moveId = '';
  it('more empties than filled waits for approval and changes nothing yet; admin cannot close the day', async () => {
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'ph-3', customerId: id.cust, empties19: 3 }).expect(201);
    expect(r.body.emptiesWaitingApproval).toBe(3);
    expect((await app.get(BottlesService).summary(id.cust)).bottles).toBe(2);
    const list = await http.get('/bottle-returns').set(auth(tok.admin)).expect(200);
    const p = list.body.find((x: any) => x.customer.id === id.cust);
    moveId = p.id;
    expect(p.preview.carries).toBe(2000); // only 2 bottles are out: they carry 2 × 1000
    const c = await http.post('/day-close').set(auth(tok.admin)).send({ date: today }).expect(400);
    expect(c.body.message).toMatch(/bottle return/);
    // the customer app does not see it
    await prisma.customer.update({ where: { id: id.cust }, data: { passwordHash: await argon2.hash('cust-123'), mustSetPassword: false } });
    tok.cust = (await http.post('/auth/customer/login').send({ phone: '03451112222', password: 'cust-123' }).expect(200)).body.accessToken;
    const st = await http.get('/me/bottles').set(auth(tok.cust)).expect(200);
    expect(st.body.rows.find((x: any) => x.moveId === moveId)).toBeUndefined();
  });

  it('owner/admin approves some bottles with an edited deposit amount; reason required', async () => {
    await http.post(`/bottle-returns/${moveId}/decide`).set(auth(tok.admin)).send({ qty: 2, depositAmount: 1500 }).expect(400);
    const d = await http.post(`/bottle-returns/${moveId}/decide`).set(auth(tok.admin)).send({ qty: 2, depositAmount: 1500, reason: 'One bottle chipped' }).expect(201);
    expect(d.body.after.bottles).toBe(0);
    const s = await app.get(BottlesService).summary(id.cust);
    expect(s.bottles).toBe(0);
    expect(s.needed).toBe(500); // 2000 carried, 1500 posted: 500 stays until the owner adjusts damages
    expect(s.due).toBe(-1500); // refundable
    // can still be changed before the day closes
    await http.post(`/bottle-returns/${moveId}/decide`).set(auth(tok.owner)).send({ qty: 2, reason: 'Full deposit after all' }).expect(201);
    expect((await app.get(BottlesService).summary(id.cust)).due).toBe(-2000);
  });

  it('deposit needed: each bottle keeps the rate of the day it went out; returns release the newest first', async () => {
    const c = await prisma.customer.create({ data: { name: 'Rate Test', phone: '03459990000', areaId: 'C', status: 'ACTIVE' } });
    await prisma.customerPrice.createMany({ data: [
      { customerId: c.id, productId: 'DEP', price: 1000, effectiveFrom: toDbDate('2026-01-01') },
      { customerId: c.id, productId: 'DEP', price: 1500, effectiveFrom: toDbDate('2026-06-01') },
    ] });
    const b = app.get(BottlesService);
    await prisma.bottleMove.create({ data: { customerId: c.id, postingDate: toDbDate('2026-02-01'), kind: 'delivery', qty: 1 } });
    expect((await b.walk(c.id)).needed).toBe(1000);
    await prisma.bottleMove.create({ data: { customerId: c.id, postingDate: toDbDate('2026-07-01'), kind: 'delivery', qty: 1 } });
    expect((await b.walk(c.id)).needed).toBe(2500); // old bottle stays at 1000, new one at 1500
    await prisma.bottleMove.create({ data: { customerId: c.id, postingDate: toDbDate('2026-08-01'), kind: 'empties', qty: -1 } });
    expect((await b.walk(c.id)).needed).toBe(1000); // the 1500 bottle came off first
  });

  it('no-QR sale: cash waits in no-QR collections until the admin allocates it', async () => {
    const r = await http.post('/deliveries').set(auth(tok.rider)).send({ clientId: 'ph-4', items: [{ productId: 'R19', qty: 1 }], cash: 150 }).expect(201);
    expect(r.body.noqr).toBe(true);
    expect(await balance('noqr')).toBe(-150);
    const list = await http.get('/noqr').set(auth(tok.admin)).expect(200);
    const n = list.body.find((x: any) => x.ref === r.body.ref);
    expect(n.given).toEqual({ name: null, phone: null }); // name and mobile are optional
    const c2 = await http.post('/customers').set(auth(tok.owner)).send({ name: 'Walk Up', phone: '03452223333', areaId: 'C' }).expect(201);
    id.cust2 = c2.body.id;
    const al = await http.post(`/noqr/${n.id}/allocate`).set(auth(tok.admin)).send({ customerId: id.cust2 }).expect(201);
    expect(al.body.bill).toBe(150);
    expect(await balance('noqr')).toBe(0);
    expect(await balance('ar:' + id.cust2)).toBe(0);
    await http.post(`/noqr/${n.id}/allocate`).set(auth(tok.admin)).send({ customerId: id.cust2 }).expect(400);
  });

  it('not delivered: the reason is saved', async () => {
    await http.post('/visits').set(auth(tok.rider)).send({ customerId: id.cust2, code: 'other' }).expect(400);
    await http.post('/visits').set(auth(tok.rider)).send({ customerId: id.cust2, code: 'not-home' }).expect(201);
  });

  it('handovers: cash stays with the sender until the receiver accepts', async () => {
    const recv = await http.get('/handovers/receivers').set(auth(tok.rider)).expect(200);
    expect(recv.body.map((u: any) => u.role).sort()).toEqual(expect.arrayContaining(['ADMIN', 'OWNER']));
    await http.post('/handovers').set(auth(tok.rider)).send({ toUserId: id.admin, amount: 999999 }).expect(400);
    const h = await http.post('/handovers').set(auth(tok.rider)).send({ toUserId: id.admin, amount: 1000, clientId: 'ho-1' }).expect(201);
    expect(h.body.ref).toMatch(/^HO-\d{6}$/);
    const s = await http.get('/rider/summary').set(auth(tok.rider)).expect(200);
    expect(s.body.handoverInTransit).toBe(1000);
    expect(s.body.cashFree).toBe(s.body.cashWithMe - 1000);
    await http.post(`/handovers/${h.body.id}/accept`).set(auth(tok.rider)).expect(403);
    const cashBefore = await balance('cash:' + id.rider);
    await http.post(`/handovers/${h.body.id}/accept`).set(auth(tok.admin)).expect(201);
    expect(await balance('cash:' + id.rider)).toBe(cashBefore - 1000);
    expect(await balance('cash:' + id.admin)).toBe(1000);
    const h2 = await http.post('/handovers').set(auth(tok.rider)).send({ toUserId: id.admin, amount: 100 }).expect(201);
    await http.post(`/handovers/${h2.body.id}/reject`).set(auth(tok.admin)).send({ reason: 'Count is wrong' }).expect(201);
    const h3 = await http.post('/handovers').set(auth(tok.rider)).send({ toUserId: id.admin, amount: 100 }).expect(201);
    await http.post(`/handovers/${h3.body.id}/cancel`).set(auth(tok.rider)).expect(201);
  });

  it('off-day booking: one per day, cancel until delivered, delivered with the off-day charge', async () => {
    const c = await http.post('/customers').set(auth(tok.owner)).send({ name: 'Off Day', phone: '03454445555', areaId: 'D' }).expect(201);
    await prisma.customer.update({ where: { id: c.body.id }, data: { passwordHash: await argon2.hash('cust-123'), mustSetPassword: false } });
    const t = (await http.post('/auth/customer/login').send({ phone: '03454445555', password: 'cust-123' }).expect(200)).body.accessToken;
    const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
    const b = await http.post('/me/offday').set(auth(t)).send({ forDate: tomorrow, qty: 2 }).expect(201);
    expect(b.body.amount).toBe(400); // 2 × (150 + 50)
    expect(b.body.ref).toMatch(/^OFF-\d{5}$/);
    await http.post('/me/offday').set(auth(t)).send({ forDate: tomorrow, qty: 1 }).expect(400);
    await http.post(`/me/offday/${b.body.id}/cancel`).set(auth(t)).expect(201);
    await http.post('/me/offday').set(auth(t)).send({ forDate: tomorrow, qty: 1 }).expect(201);
    expect((await http.get('/me/offday').set(auth(t)).expect(200)).body.length).toBe(1);
    // a booking for today (made in the morning) is on the rider's route and delivered with the off-day charge
    const actor = { kind: 'customer' as const, id: c.body.id, name: 'Off Day' };
    const today10am = new Date(today + 'T05:00:00Z');
    const bt = await app.get(OffDayService).book(actor, today, 1, today10am);
    const route = await http.get('/rider/route').set(auth(tok.rider)).expect(200);
    const stop = route.body.stops.find((x: any) => x.customer.id === c.body.id);
    expect(stop.kind).toBe('offday');
    const d = await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: c.body.id, items: [{ productId: 'R19', qty: 1 }], offDayBookingId: bt.id }).expect(201);
    expect(d.body.bill).toBe(200);
    expect((await prisma.offDayBooking.findUniqueOrThrow({ where: { id: bt.id } })).status).toBe('DELIVERED');
    await http.post(`/me/offday/${bt.id}/cancel`).set(auth(t)).expect(400);
  });

  it('deactivated customer: payments and bottle returns only', async () => {
    await http.post(`/customers/${id.cust2}/deactivate`).set(auth(tok.owner)).send({}).expect(201);
    await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: id.cust2, items: [{ productId: 'R19', qty: 1 }] }).expect(400);
    await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: id.cust2, cash: 100 }).expect(201);
  });

  it('split rule', () => {
    expect(DeliveriesService.split(500, 300, 1000)).toEqual({ water: 300, deposit: 200, advance: 0 });
    expect(DeliveriesService.split(500, -200, 100)).toEqual({ water: 0, deposit: 100, advance: 400 });
  });

  it('admin can close the day once returns are decided and no-QR sales allocated', async () => {
    const left = await http.post('/day-close').set(auth(tok.admin)).send({ date: today }).expect(400);
    expect(left.body.message).toMatch(/not delivered/);
    const route = await http.get('/rider/route').set(auth(tok.admin)).expect(200);
    for (const s of route.body.stops.filter((x: any) => x.status === 'pending')) await http.post('/visits').set(auth(tok.admin)).send({ customerId: s.customer.id, code: 'not-needed' }).expect(201);
    await http.post('/day-close').set(auth(tok.admin)).send({ date: today }).expect(201);
    // rider entries are now locked
    await http.post('/deliveries').set(auth(tok.rider)).send({ customerId: id.cust, cash: 10 }).expect(423);
    await http.post(`/bottle-returns/${moveId}/decide`).set(auth(tok.owner)).send({ qty: 1, reason: 'Recount after close' }).expect(423);
  });
});
