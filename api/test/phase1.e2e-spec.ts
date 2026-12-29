// Phase 1 end-to-end tests against a real PostgreSQL test database.
// Run test/setup-db.sh first (npm run test:e2e does it through the pretest script).
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://cyanbay:cyanbay@localhost:5432/cyanbay_test';
process.env.SMS_PROVIDER = 'console';
process.env.JWT_SECRET = 'test-secret';

import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { resetDb } from './reset-db';
import { configure } from '../src/main';
import { SmsService, ConsoleSmsProvider } from '../src/sms/sms.service';
import { PrismaService } from '../src/common/prisma.service';
import { PostingService } from '../src/ledger/posting.service';
import { todayPk } from '../src/common/dates';

describe('Phase 1: foundation', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let outbox: ConsoleSmsProvider['outbox'];
  let prisma: PrismaService;
  const today = todayPk();
  const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  const lastCode = (phone: string) => {
    const m = [...outbox].reverse().find((x) => x.to === phone);
    return m ? m.text.match(/\b(\d{6})\b/)![1] : '';
  };
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  let owner = '', admin = '', rider = '', customer = '';
  let adminId = '', riderId = '', custId = '';

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication());
    await app.init();
    http = request(app.getHttpServer()) as any;
    outbox = (app.get(SmsService).provider as ConsoleSmsProvider).outbox;
    prisma = app.get(PrismaService);
  });
  afterAll(async () => app && app.close());

  it('health check', async () => {
    await http.get('/health').expect(200, { ok: true });
  });

  it('owner first sign-in needs an SMS code, then sets a password', async () => {
    const r = await http.post('/auth/staff/login').send({ phone: '03000000000', password: 'x' }).expect(403);
    expect(r.body.error).toBe('SET_PASSWORD');
    await http.post('/auth/otp/request').send({ audience: 'staff', phone: '0300-0000000', purpose: 'first-login' }).expect(200);
    const code = lastCode('03000000000');
    expect(code).toHaveLength(6);
    await http.post('/auth/otp/verify').send({ audience: 'staff', phone: '03000000000', code: '000000' === code ? '111111' : '000000', newPassword: 'owner-pass' }).expect(400);
    const ok = await http.post('/auth/otp/verify').send({ audience: 'staff', phone: '03000000000', code, newPassword: 'owner-pass' }).expect(200);
    owner = ok.body.accessToken;
    expect(ok.body.user.role).toBe('OWNER');
    const me = await http.get('/auth/me').set(auth(owner)).expect(200);
    expect(me.body.role).toBe('OWNER');
  });

  it('wrong password is refused; a used refresh token can be repeated only for a short time', async () => {
    await http.post('/auth/staff/login').send({ phone: '03000000000', password: 'nope' }).expect(401);
    const r = await http.post('/auth/staff/login').send({ phone: '+92 300 0000000', password: 'owner-pass' }).expect(200);
    const n = await http.post('/auth/refresh').send({ refreshToken: r.body.refreshToken }).expect(200);
    expect(n.body.accessToken).toBeTruthy();
    // the reply may be lost on a weak signal: the same token can be repeated for a short time, not longer
    const again = await http.post('/auth/refresh').send({ refreshToken: r.body.refreshToken }).expect(200);
    await http.get('/auth/me').set(auth(again.body.accessToken)).expect(200);
    await prisma.refreshToken.updateMany({ where: { usedAt: { not: null } }, data: { usedAt: new Date(Date.now() - 6 * 60e3) } });
    await http.post('/auth/refresh').send({ refreshToken: r.body.refreshToken }).expect(401);
    // signing out also stops the token before the current one; another device stays signed in
    const other = (await http.post('/auth/staff/login').send({ phone: '03000000000', password: 'owner-pass' }).expect(200)).body.refreshToken;
    const last = (await http.post('/auth/refresh').send({ refreshToken: n.body.refreshToken }).expect(200)).body.refreshToken;
    await http.post('/auth/logout').send({ refreshToken: last }).expect(200);
    await http.post('/auth/refresh').send({ refreshToken: last }).expect(401);
    await http.post('/auth/refresh').send({ refreshToken: n.body.refreshToken }).expect(401);
    await http.post('/auth/refresh').send({ refreshToken: other }).expect(200);
  });

  it('owner adds staff; they set their password by SMS code', async () => {
    const a = await http.post('/users').set(auth(owner)).send({ name: 'Hamza', phone: '03001112222', role: 'ADMIN', branchId: 'MC' }).expect(201);
    adminId = a.body.id;
    const r = await http.post('/users').set(auth(owner)).send({ name: 'Imran', phone: '03003334444', role: 'RIDER', branchId: 'MC' }).expect(201);
    riderId = r.body.id;
    expect(r.body.hasSignOutCode).toBe(true);
    admin = (await http.post('/auth/otp/verify').send({ audience: 'staff', phone: '03001112222', code: lastCode('03001112222'), newPassword: 'admin-pass' }).expect(200)).body.accessToken;
    rider = (await http.post('/auth/otp/verify').send({ audience: 'staff', phone: '03003334444', code: lastCode('03003334444'), newPassword: 'rider-pass' }).expect(200)).body.accessToken;
    await http.post('/users').set(auth(admin)).send({ name: 'X', phone: '03009999999', role: 'RIDER' }).expect(403);
    const list = await http.get('/users').set(auth(admin)).expect(200);
    expect(list.body.find((u: any) => u.role === 'OWNER')).toBeDefined();
    expect(await prisma.account.findUnique({ where: { code: 'cash:' + riderId } })).toBeTruthy();
  });

  it('setup: areas visible; only the owner sets prices, from today onwards', async () => {
    await http.patch('/setup/areas/A').set(auth(owner)).send({ riderId }).expect(200);
    const areas = await http.get('/setup/areas').set(auth(admin)).expect(200);
    expect(areas.body.map((a: any) => a.id)).toEqual(['A', 'B']);
    const branches = await http.get('/setup/branches').set(auth(admin)).expect(200);
    expect(branches.body.find((b: any) => b.id === 'MB')).toBeDefined(); // the admin sees the Master branch too
    expect((await http.get('/setup/branches').set(auth(rider)).expect(200)).body.find((b: any) => b.id === 'MB')).toBeUndefined();
    await http.post('/setup/areas/A/prices').set(auth(admin)).send({ effectiveFrom: tomorrow, prices: { R19: 160 } }).expect(403);
    await http.post('/setup/areas/A/prices').set(auth(owner)).send({ effectiveFrom: '2020-01-01', prices: { R19: 160 } }).expect(400);
    const p = await http.post('/setup/areas/A/prices').set(auth(owner)).send({ effectiveFrom: tomorrow, prices: { R19: 160 } }).expect(201);
    expect(p.body.prices.R19).toBe(160);
    const now = await http.get('/setup/areas/A/prices').set(auth(admin)).expect(200);
    expect(now.body.prices.R19).toBe(150);
  });

  it('customer signs up in the app, waits, and the owner approves with own prices', async () => {
    const s = await http.post('/auth/customer/signup').send({ name: 'Ahmed Khan', phone: '03215556666', address: 'House 12' }).expect(201);
    expect(s.body.status).toBe('PENDING');
    await http.post('/auth/customer/signup').send({ name: 'Again', phone: '03215556666' }).expect(409);
    const v = await http.post('/auth/otp/verify').send({ audience: 'customer', phone: '03215556666', code: lastCode('03215556666'), newPassword: 'cust-pass' }).expect(200);
    customer = v.body.accessToken; custId = v.body.customer.id;
    expect((await http.get('/me/account').set(auth(customer)).expect(200)).body.status).toBe('PENDING');
    await http.get('/customers').set(auth(customer)).expect(403);
    await http.post(`/customers/${custId}/approve`).set(auth(admin)).send({ areaId: 'A' }).expect(403);
    const ap = await http.post(`/customers/${custId}/approve`).set(auth(owner)).send({ areaId: 'A', prices: { R19: 140 }, creditLimit: 3000 }).expect(201);
    expect(ap.body.status).toBe('ACTIVE');
    const me = await http.get('/me/account').set(auth(customer)).expect(200);
    expect(me.body.prices.R19).toBe(140);
    expect(me.body.prices.R13).toBe(110);
    expect(me.body.creditLimit).toBe(3000);
    expect(me.body.number).toMatch(/^CB-\d{6}$/);
    // rider sees customers in his area
    const rl = await http.get('/customers').set(auth(rider)).expect(200);
    expect(rl.body.rows.map((r: any) => r.id)).toContain(custId);
  });

  it('rejected sign-up cannot sign in and sees the helpline; owner can send it back for approval', async () => {
    await http.post('/auth/customer/signup').send({ name: 'Bad Number', phone: '03337778888' }).expect(201);
    await http.post('/auth/otp/verify').send({ audience: 'customer', phone: '03337778888', code: lastCode('03337778888'), newPassword: 'pass123' }).expect(200);
    const c = await prisma.customer.findUniqueOrThrow({ where: { phone: '03337778888' } });
    await http.post(`/customers/${c.id}/reject`).set(auth(owner)).send({ reason: 'Outside our area' }).expect(201);
    const r = await http.post('/auth/customer/login').send({ phone: '03337778888', password: 'pass123' }).expect(403);
    expect(r.body.message).toContain('03-111-128-128');
    await http.post('/auth/customer/signup').send({ name: 'Try again', phone: '03337778888' }).expect(403);
    await http.post(`/customers/${c.id}/review-again`).set(auth(owner)).expect(201);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('PENDING');
  });

  it('owner journal posts balanced entries; the statement shows them; unbalanced is refused', async () => {
    await http.post('/ledger/journal').set(auth(owner)).send({ postingDate: today, reason: 'Opening balance', lines: [{ account: 'ar:' + custId, debit: 500 }, { account: 'equity', credit: 400 }] }).expect(400);
    const j = await http.post('/ledger/journal').set(auth(owner)).send({ postingDate: today, reason: 'Opening balance', lines: [{ account: 'ar:' + custId, debit: 500 }, { account: 'equity', credit: 500 }] }).expect(201);
    expect(j.body.ref).toMatch(/^TX-\d{6}$/);
    const st = await http.get('/me/statement').set(auth(customer)).expect(200);
    expect(st.body.closing).toBe(500);
    expect(st.body.rows[0].ref).toBe(j.body.ref);
    await http.post('/ledger/journal').set(auth(admin)).send({ postingDate: today, reason: 'try it', lines: [] }).expect(403);
  });

  it('the database itself refuses an unbalanced entry', async () => {
    const acc = await prisma.account.findUniqueOrThrow({ where: { code: 'equity' } });
    await expect(prisma.$transaction(async (db) => {
      await db.transaction.create({ data: { type: 'test', postingDate: new Date(today + 'T00:00:00Z'), createdBy: 'test', lockRole: 'owner', lines: { create: [{ accountId: acc.id, debit: 10, credit: 0, postingDate: new Date(today + 'T00:00:00Z') }] } } });
    })).rejects.toThrow(/UNBALANCED/);
  });

  it('a phone resending the same entry does not post it twice', async () => {
    const posting = app.get(PostingService);
    const actor = { kind: 'staff' as const, id: riderId, name: 'Imran', role: 'RIDER' as const };
    const input = { type: 'test', postingDate: today, clientId: 'phone-abc-1', lines: [{ account: 'cash:' + riderId, debit: 100 }, { account: 'ar:' + custId, credit: 100 }] };
    const a = await posting.post(actor, input);
    const b = await posting.post(actor, input);
    expect(b.duplicate).toBe(true);
    expect(b.tx.id).toBe(a.tx.id);
    expect(a.tx.lockRole).toBe('admin'); // rider entries are locked by the admin's close
  });

  it('closing a day locks it; only the owner reopens, with a reason', async () => {
    await http.post('/day-close').set(auth(owner)).send({ date: today }).expect(201);
    await http.post('/day-close').set(auth(owner)).send({ date: today }).expect(400);
    const r = await http.post('/ledger/journal').set(auth(owner)).send({ postingDate: today, reason: 'Late entry', lines: [{ account: 'ar:' + custId, debit: 50 }, { account: 'equity', credit: 50 }] }).expect(423);
    expect(r.body.error).toBe('DAY_CLOSED');
    // the closed day's entries cannot be changed directly in the database either
    await expect(prisma.transaction.updateMany({ where: { lockRole: 'owner', postingDate: new Date(today + 'T00:00:00Z') }, data: { note: 'changed' } })).rejects.toThrow(/DAY_CLOSED/);
    await http.post('/day-close/reopen').set(auth(admin)).send({ role: 'owner', date: today, reason: 'Missing entry' }).expect(403);
    await http.post('/day-close/reopen').set(auth(owner)).send({ role: 'owner', date: today, reason: 'no' }).expect(400);
    await http.post('/day-close/reopen').set(auth(owner)).send({ role: 'owner', date: today, reason: 'Missing entry' }).expect(201);
    await http.post('/ledger/journal').set(auth(owner)).send({ postingDate: today, reason: 'Late entry', lines: [{ account: 'ar:' + custId, debit: 50 }, { account: 'equity', credit: 50 }] }).expect(201);
    const s = await http.get('/day-close/status').set(auth(admin)).expect(200);
    expect(s.body.rows.find((x: any) => x.role === 'owner').closed).toBe(false);
  });

  it('ledger access follows the visibility rules', async () => {
    await http.get('/ledger/accounts/jazz').set(auth(admin)).expect(200);
    await http.get('/ledger/accounts/cash:' + riderId).set(auth(admin)).expect(200);
    await http.get('/ledger/accounts/cash:' + adminId).set(auth(rider)).expect(403);
    await http.get('/ledger/accounts/cash:' + riderId).set(auth(rider)).expect(200);
    const list = await http.get('/ledger/accounts').set(auth(owner)).expect(200);
    expect(list.body.find((a: any) => a.code === 'equity').balance).toBe(-550);
  });

  it('the audit log records actions and cannot be changed', async () => {
    const log = await http.get('/audit').set(auth(owner)).expect(200);
    const actions = log.body.map((r: any) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['Customer approved', 'Customer rejected', 'Day closed', 'Day reopened', 'User added', 'Journal entry posted']));
    await expect(prisma.auditLog.deleteMany({})).rejects.toThrow(/AUDIT_APPEND_ONLY/);
  });
});
