// End-to-end tests for editing customers, users and products, automatically generated codes, and the admin's view of all data.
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
import { PricingService } from '../src/setup/pricing.service';
import { todayPk, toDbDate } from '../src/common/dates';

describe('Editing, codes and admin view access', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const today = todayPk(), month = today.slice(0, 7), everyDay = [0, 1, 2, 3, 4, 5, 6];
  const tok: Record<string, string> = {}, ids: Record<string, string> = {};
  const call = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', who: string, path: string, body?: object, code?: number) => { const r = http[m](path).set({ Authorization: 'Bearer ' + tok[who] }); return (body ? r.send(body) : r).expect(code ?? (m === 'post' ? 201 : 200)).then((x: any) => x.body); };
  const get = (who: string, path: string, code?: number) => call('get', who, path, undefined, code);
  const post = (who: string, path: string, body: object = {}, code?: number) => call('post', who, path, body, code);
  const patch = (who: string, path: string, body: object, code?: number) => call('patch', who, path, body, code);
  const del = (who: string, path: string, code?: number) => call('delete', who, path, undefined, code);
  const sessions = (subjectId: string) => prisma.refreshToken.count({ where: { subjectId, revokedAt: null } });
  const openCodes = (phone: string) => prisma.otpCode.count({ where: { phone, usedAt: null } });
  const product = async (id: string) => (await get('owner', '/setup/products')).find((p: any) => p.id === id);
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
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    await staff('owner', '03000000000', 'OWNER', 'MB'); await staff('admin', '03001112222', 'ADMIN'); await staff('admin2', '03001113333', 'ADMIN');
    await staff('rider', '03301112222', 'RIDER'); await staff('rep', '03307778888', 'BRANCH_REP'); await staff('mrider', '03301114444', 'RIDER', 'MB');
    await patch('owner', '/setup/areas/A', { riderId: ids.rider, deliveryDays: everyDay });
  });
  afterAll(async () => app && app.close());

  it('customers: the owner sets limits when adding and edits every field; the admin only adds', async () => {
    const c = await post('owner', '/customers', { name: 'Ali Raza', phone: '03471110001', areaId: 'A', address: 'House 5', idn: 'X1', creditLimit: 7000, overpayLimit: 2000 });
    ids.ali = c.id;
    expect(await get('owner', '/customers/' + c.id)).toMatchObject({ creditLimit: 7000, overpayLimit: 2000 });
    await post('admin', '/customers', { name: 'Sara Khan', phone: '03471110002', areaId: 'A', creditLimit: 9000 }, 403);
    const s = await post('admin', '/customers', { name: 'Sara Khan', phone: '03471110002', areaId: 'A' });
    expect(s.status).toBe('PENDING');
    await patch('admin', '/customers/' + c.id, { name: 'Changed' }, 403);

    await http.post('/auth/customer/first-password').send({ phone: '03471110001', temporaryPassword: c.temporaryPassword, newPassword: 'cust-1234' }).expect(200);
    await http.post('/auth/otp/request').send({ audience: 'customer', phone: '03471110001', purpose: 'reset' }).expect(200);
    expect(await sessions(c.id)).toBe(1); expect(await openCodes('03471110001')).toBe(1);

    // saving the same number keeps the customer signed in
    await patch('owner', '/customers/' + c.id, { name: 'Ali Raza Khan', phone: '03471110001', address: '', idn: '', creditLimit: 8000 });
    expect(await sessions(c.id)).toBe(1);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'Customer changed' }, orderBy: { id: 'desc' } });
    expect(log.data).toEqual({ before: { name: 'Ali Raza', address: 'House 5', idn: 'X1', creditLimit: 7000 }, after: { name: 'Ali Raza Khan', address: null, idn: null, creditLimit: 8000 } });
    expect((await prisma.account.findUniqueOrThrow({ where: { code: 'ar:' + c.id } })).name).toContain('Ali Raza Khan');

    await patch('owner', '/customers/' + c.id, { phone: '03471110002' }, 409);
    await patch('owner', '/customers/' + c.id, { phone: '123' }, 400);
    expect(await patch('owner', '/customers/' + c.id, { phone: '+92 347 1110009' })).toMatchObject({ phone: '03471110009', number: c.number });
    expect(await sessions(c.id)).toBe(0); expect(await openCodes('03471110001')).toBe(0);
    tok.cust = (await http.post('/auth/customer/login').send({ phone: '03471110009', password: 'cust-1234' }).expect(200)).body.accessToken;
  });

  it('users: name, mobile, role and branch can be changed within limits', async () => {
    const u = await post('owner', '/users', { name: 'Bilal', phone: '03310000001', role: 'RIDER', branchId: 'MC' });
    await patch('admin', '/users/' + u.id, { name: 'Other' }, 403);
    await patch('owner', '/users/' + u.id, { phone: '03001112222' }, 409);
    expect(await patch('owner', '/users/' + u.id, { name: 'Bilal Ahmed', phone: '03310000002' })).toMatchObject({ name: 'Bilal Ahmed', phone: '03310000002', hasSignOutCode: true });
    expect(await openCodes('03310000001')).toBe(0); expect(await openCodes('03310000002')).toBe(1); // a new code to set the password

    await patch('owner', '/users/' + u.id, { role: 'BRANCH_REP', branchId: null }, 400);
    await patch('owner', '/users/' + u.id, { branchId: 'NOPE' }, 400);
    expect(await patch('owner', '/users/' + u.id, { role: 'BRANCH_REP', branchId: 'MB' })).toMatchObject({ role: 'BRANCH_REP', branchId: 'MB', hasSignOutCode: false });
    expect(await prisma.account.findUnique({ where: { code: 'cash:' + u.id } })).toMatchObject({ name: 'Cash with Bilal Ahmed', branchId: 'MB' });
    expect(await patch('owner', '/users/' + u.id, { role: 'RIDER', branchId: null })).toMatchObject({ branchId: null, hasSignOutCode: true });

    await patch('owner', '/users/' + ids.owner, { role: 'ADMIN' }, 400);
    expect((await patch('owner', '/users/' + ids.rider, { role: 'ADMIN' }, 400)).message).toMatch(/Model Colony North/);
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.rep, dir: 'in', amount: 100, note: 'Opening cash' });
    expect((await patch('owner', '/users/' + ids.rep, { branchId: 'MB' }, 400)).message).toMatch(/PKR 100/);
    await patch('owner', '/users/' + ids.rep, { name: 'rep' }); // other changes are fine
    expect(await sessions(ids.rep)).toBe(1);
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.rep, dir: 'out', amount: 100, note: 'Taken back' });

    await staff('temp', '03310000003', 'ADMIN');
    const h = await prisma.handover.create({ data: { fromUserId: ids.rep, toUserId: ids.temp, amount: 50 } });
    expect((await patch('owner', '/users/' + ids.temp, { role: 'ACCOUNTANT' }, 400)).message).toMatch(/open handover/);
    await prisma.handover.delete({ where: { id: h.id } });
    await patch('owner', '/users/' + ids.temp, { role: 'ACCOUNTANT' });
    expect(await sessions(ids.temp)).toBe(0);
  });

  it('codes are generated in order, never twice, and a typed code still works', async () => {
    expect(await get('owner', '/setup/next-code/areas')).toEqual({ code: 'SA001' });
    await get('owner', '/setup/next-code/nothing', 400);
    await get('admin', '/setup/next-code/areas', 403);
    await post('owner', '/setup/areas', { id: 'SA002', name: 'Typed', branchId: 'MC' });
    const made = await Promise.all([1, 2, 3].map((n) => post('owner', '/setup/areas', { name: 'Area ' + n, branchId: 'MC' })));
    expect(made.map((a) => a.id).sort()).toEqual(['SA001', 'SA003', 'SA004']);
    await post('owner', '/setup/areas', { id: 'COUNTER', name: 'Counter', branchId: 'MC' }, 400);
    await post('owner', '/setup/areas', { id: 'A', name: 'Again', branchId: 'MC' }, 400);

    expect((await post('owner', '/setup/branches', { name: 'New branch' })).id).toBe('BR001');
    await post('owner', '/setup/branches', { id: 'ADM', name: 'Clash' }, 400);

    const item = await post('owner', '/store/items', { name: 'Pump', pay: 'cash', cashPrice: 500 });
    expect(item.code).toBe('SI001');
    await del('owner', '/store/items/' + item.id);
    const next = await post('owner', '/store/items', { name: 'Stand', pay: 'cash', cashPrice: 500 });
    expect(next.code).toBe('SI002'); // deleted codes are not given again
    await post('owner', '/store/items', { code: 'SI002', name: 'Clash' }, 400);
    expect((await patch('owner', '/store/items/' + next.id, { code: 'STAND' })).code).toBe('STAND');
    expect((await patch('owner', '/store/items/' + next.id, { active: false })).code).toBe('STAND');

    // a new area whose code sorts first does not take over the walk-in prices
    await post('owner', '/setup/areas', { id: '0A', name: 'Sorts first', branchId: 'MC' });
    expect((await app.get(PricingService).goodsPrices('MC', null)).B19).toBe(1200);
  });

  it('products: the code can change, the internal key stays, and notes show the current code', async () => {
    expect(await product('R19')).toMatchObject({ code: '19L', kindLocked: expect.any(String) });
    expect(await product('R13')).toMatchObject({ code: '13L' });
    const sale = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 2 }, { productId: 'R13', qty: 1 }], cash: 300 });
    ids.sale = sale.id;
    const views = async () => Promise.all([
      get('owner', `/customers/${ids.ali}/statement`), get('owner', `/customers/${ids.ali}/statement/combined`), get('cust', '/me/statement/combined'),
      get('owner', `/ledger/accounts/cash:${ids.rider}`), get('owner', '/register'), get('owner', `/riders/${ids.rider}/activity`),
    ]).then((v) => v.map((x) => JSON.stringify(x)));
    for (const v of await views()) { expect(v).toContain('2 × 19L, 1 × 13L'); expect(v).not.toContain('× R19'); }

    await patch('owner', '/setup/products/R13', { code: '19L' }, 400);
    await patch('owner', '/setup/products/R13', { code: 'bad code' }, 400);
    expect(await patch('owner', '/setup/products/R13', { code: 'SMALL', name: 'Small refill', kind: 'BOTTLE', litres: 12, active: true })).toMatchObject({ id: 'R13', code: 'SMALL' });
    for (const v of await views()) expect(v).toContain('1 × SMALL');
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } })).note).toContain('2 × R19'); // what was saved stays
    await patch('admin', '/deliveries/' + sale.id, { items: [{ productId: 'R19', qty: 2 }], empties19: 0, cash: 300, reason: 'No small bottle' });
    expect((await get('admin', `/deliveries/${sale.id}/correction`)).history[0].note).toContain('1 × SMALL');

    // a new product may take a freed code without taking the internal key
    const other = await post('owner', '/setup/products', { code: 'R13', name: 'Other', kind: 'SERVICE', active: false });
    expect(other).toMatchObject({ id: 'PR001', code: 'R13', active: false });
    await del('owner', '/setup/products/PR001');
  });

  it('products: only unused custom products change kind; everything else stays editable', async () => {
    await patch('owner', '/setup/products/R19', { kind: 'GOODS' }, 400);
    await patch('owner', '/setup/products/DEP', { kind: 'DEPOSIT', name: 'Deposit' });
    const p = await post('owner', '/setup/products', { name: 'Five litre', kind: 'BOTTLE', litres: 5 });
    expect(p).toMatchObject({ id: 'PR002', code: 'PR002' });
    expect((await product(p.id)).kindLocked).toBeNull();
    await patch('owner', '/setup/products/' + p.id, { kind: 'DEPOSIT' }, 400);
    expect(await patch('owner', '/setup/products/' + p.id, { kind: 'GOODS', trackStock: true, countAtClose: true })).toMatchObject({ kind: 'GOODS', litres: null, revenueAccountCode: 'rev:goods', trackStock: true });
    await patch('owner', '/setup/products/' + p.id, { kind: 'BOTTLE' }, 400); // needs litres
    expect(await patch('owner', '/setup/products/' + p.id, { kind: 'BOTTLE', litres: 5 })).toMatchObject({ kind: 'BOTTLE', revenueAccountCode: 'rev:bottles', trackStock: false, countAtClose: false });

    await post('owner', `/customers/${ids.ali}/prices`, { effectiveFrom: today, prices: { [p.id]: 60 }, reason: 'New product' });
    await post('owner', '/loyalty/rules', { effectiveFrom: today, per19: 1, points: { [p.id]: 1 } });
    await patch('owner', '/setup/products/' + p.id, { kind: 'SERVICE' }, 400);
    await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: p.id, qty: 2 }] });
    await post('owner', '/loyalty/rules', { effectiveFrom: today, per19: 1 });
    expect((await product(p.id)).kindLocked).toMatch(/sales/);
    await patch('owner', '/setup/products/' + p.id, { kind: 'SERVICE' }, 400);
    expect(await patch('owner', '/setup/products/' + p.id, { code: '5L', name: '5L refill', kind: 'BOTTLE', litres: 5.5, active: false })).toMatchObject({ code: '5L', active: false });
    expect(JSON.stringify(await get('cust', '/me/points'))).toContain('2 × 5L');

    const g = await post('owner', '/setup/products', { name: 'Tap', kind: 'GOODS', trackStock: true });
    await post('owner', '/stock/purchases', { items: [{ productId: g.id, qty: 5, cost: 0 }] });
    await patch('owner', '/setup/products/' + g.id, { kind: 'SERVICE' }, 400);
    ids.handover = (await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: g.id, qty: 2 }] })).id;
  });

  it('admin sees what the owner sees, Master branch included', async () => {
    await post('owner', '/setup/areas', { id: 'M', name: 'Master area', branchId: 'MB', riderId: ids.mrider, deliveryDays: everyDay });
    await post('owner', '/setup/areas/M/prices', { effectiveFrom: today, prices: { R19: 200, DEP: 1000 } });
    ids.vip = (await post('owner', '/customers', { name: 'Master Customer', phone: '03471110005', areaId: 'M' })).id;
    ids.msale = (await post('mrider', '/deliveries', { customerId: ids.vip, items: [{ productId: 'R19', qty: 1 }], cash: 100 })).id;
    await post('owner', '/ledger/adjust', { holder: 'bank', dir: 'in', amount: 5000, note: 'Opening balance' });
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.owner, dir: 'in', amount: 700, note: 'Opening balance' });

    const same = ['/users', '/setup/branches', '/setup/areas', '/setup/areas/M/prices', '/setup/branches/MB/prices', '/setup/expense-categories', '/setup/data', '/setup/rider-rules',
      '/customers', '/customers/table', '/customers/' + ids.vip, `/customers/${ids.vip}/statement/combined`, '/ledger/accounts', '/ledger/accounts/bank', '/ledger/accounts/cash:' + ids.owner,
      '/register', '/audit', '/payment-notices', '/dashboard/figures', '/notifications', '/riders', '/stock/MB/ledger',
      `/reports/pnl?from=${month}&to=${month}`, '/reports/cashflow', '/reports/cash-tree', '/reports/month-end', `/reports/trial-balance?asOf=${today}`,
      '/reports/water', '/reports/branches', '/reports/areas', '/reports/balances', '/reports/segments', '/reports/map', '/reports/litres', '/reports/delivery-plan', '/reports/deactivated'];
    for (const path of same) expect([path, await get('admin', path)]).toEqual([path, await get('owner', path)]);
    expect((await get('admin', '/customers/' + ids.vip)).area.isMaster).toBe(true);
    expect(JSON.stringify(await get('admin', '/users'))).not.toMatch(/passwordHash|"signOutCode"/);
    expect((await get('admin', '/dashboard')).bank).toBe(5000);

    const h = (await get('admin', '/handovers')).find((x: any) => x.id === ids.handover);
    expect(h).toMatchObject({ canAccept: false, canCancel: false });
    const row = (await get('admin', `/riders/${ids.mrider}/activity`)).rows.find((r: any) => r.id === ids.msale);
    expect(row.canEdit).toBe(false);

    const m = await post('admin2', '/balance-moves', { customerId: ids.ali, dir: 'dep2water', amount: 10, reason: 'Customer asked' });
    expect(await get('admin', '/balance-moves/pending')).toMatchObject([{ id: m.id, mine: false }]);
    expect(await get('admin2', '/balance-moves/pending')).toMatchObject([{ id: m.id, mine: true }]);
    await post('admin', `/balance-moves/${m.id}/cancel`, {}, 403);
  });

  it('admin still cannot change what only the owner changes', async () => {
    await post('admin', '/users', { name: 'New one', phone: '03310000009', role: 'RIDER' }, 403);
    await post('admin', '/setup/areas', { name: 'Nope', branchId: 'MC' }, 403);
    await post('admin', '/setup/branches', { name: 'Nope' }, 403);
    await patch('admin', '/setup/products/R19', { code: 'X' }, 403);
    await post('admin', '/store/items', { name: 'Nope' }, 403);
    await post('admin', '/bank-entries', { account: 'bank', kind: 'receipt', amount: 10, customerId: ids.ali }, 403);
    await post('admin', `/handovers/${ids.handover}/accept`, {}, 403);
    await call('put', 'admin', '/reports/segments/settings', { newDays: 10 }, 403);

    await post('admin', '/customers', { name: 'Hidden', phone: '03471110006', areaId: 'M' }, 400);
    await post('admin', '/balance-moves', { customerId: ids.vip, dir: 'dep2water', amount: 10, reason: 'Customer asked' }, 403);
    await post('admin', `/customers/${ids.vip}/request-deactivation`, { reason: 'Moved away' }, 403);
    await post('admin', '/deliveries', { customerId: ids.vip, cash: 10 }, 403);
    await patch('admin', '/deliveries/' + ids.msale, { items: [], empties19: 0, cash: 100, reason: 'Not allowed' }, 404);
    const n = await post('rider', '/deliveries', { noqr: { name: 'Unknown' }, items: [{ productId: 'R19', qty: 1 }], cash: 100 });
    await post('admin', `/noqr/${n.id}/allocate`, { customerId: ids.vip }, 403);
    await post('admin', `/users/${ids.mrider}/sign-out-code`, {}, 404);
    await post('admin', '/handovers/collect', { riderId: ids.mrider, amount: 50 }, 400);
    await post('admin', '/reports/meter', { branchId: 'MB', reading: 10 }, 403);

    await prisma.dayClose.create({ data: { role: 'owner', date: toDbDate(today), counts: { cash: 700 } } });
    expect((await get('admin', '/day-close/status')).rows.find((r: any) => r.role === 'owner').counts).toEqual({ cash: 700 });
  });
});
