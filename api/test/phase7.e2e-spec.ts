// Phase 7 end-to-end tests: the management app's own screens (dashboard, notifications, register, litres, meter, cash flow tree, rider
// activity and corrections, customers table, ledger, handovers, day close, delivery plan) and the owner's lists in Setup.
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
import { todayPk, toDbDate } from '../src/common/dates';

describe('Phase 7: management app', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const today = todayPk(), day = (n: number) => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const tok: Record<string, string> = {}, ids: Record<string, string> = {};
  const call = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', who: string, path: string, body?: object, code?: number) => { const r = http[m](path).set({ Authorization: 'Bearer ' + tok[who] }); return (body ? r.send(body) : r).expect(code ?? (m === 'post' ? 201 : 200)).then((x: any) => x.body); };
  const get = (who: string, path: string, code?: number) => call('get', who, path, undefined, code);
  const post = (who: string, path: string, body: object = {}, code?: number) => call('post', who, path, body, code);
  const patch = (who: string, path: string, body: object, code?: number) => call('patch', who, path, body, code);
  const del = (who: string, path: string, code?: number) => call('delete', who, path, undefined, code);
  async function staff(key: string, phone: string, role: any, branchId = 'MC') {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false, name: key }, create: { phone, name: key, role, branchId, passwordHash: hash, mustSetPassword: false } });
    if (role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + key, type: 'ASSET', userId: u.id, branchId } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken; ids[key] = u.id;
  }
  const balanced = async () => expect((await prisma.$queryRaw<any[]>`SELECT transaction_id FROM transaction_lines GROUP BY 1 HAVING SUM(debit) <> SUM(credit)`).length).toBe(0);

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    await staff('owner', '03000000000', 'OWNER', 'MB'); await staff('admin', '03001112222', 'ADMIN'); await staff('rider', '03301112222', 'RIDER'); await staff('rep', '03307778888', 'BRANCH_REP'); await staff('acct', '03335556666', 'ACCOUNTANT');
    await patch('owner', '/setup/areas/A', { riderId: ids.rider, deliveryDays: [0, 1, 2, 3, 4, 5, 6] });
    ids.sales = (await post('owner', '/setup/sales-people', { name: 'Hina' }))[0].id;
    ids.ali = (await post('owner', '/customers', { name: 'Ali Raza', phone: '03471110001', areaId: 'A', address: 'House 5, Street 2', salesPersonId: ids.sales })).id;
    ids.sara = (await post('owner', '/customers', { name: 'Sara Khan', phone: '03471110002', areaId: 'A' })).id;
  });
  afterAll(async () => app && app.close());

  it('loyalty: points per product and a sign-up bonus, given once; a rule that has started cannot be removed', async () => {
    await post('owner', '/loyalty/rules', { effectiveFrom: day(-1), per19: 2 }, 400);
    await post('owner', '/loyalty/rules', { effectiveFrom: today, per19: 2, points: { DEP: 3 } }, 400); // a deposit is not a sale
    const rules = await post('owner', '/loyalty/rules', { effectiveFrom: today, per19: 2, points: { R13: 1 }, signupPts: 50, signupAfter: 4 });
    expect(rules[0]).toMatchObject({ per19: 2, points: { R19: 2, R13: 1 }, signupPts: 50, signupAfter: 4, state: 'current', by: 'owner' });
    const next = await post('owner', '/loyalty/rules', { effectiveFrom: day(3), per19: 5 });
    expect(next[0].state).toBe('upcoming');
    await del('owner', '/loyalty/rules/' + rules[0].id, 400);
    expect((await del('owner', '/loyalty/rules/' + next[0].id)).map((r: any) => r.effectiveFrom)).not.toContain(day(3));
  });

  it('rider activity: the day with running cash, and a correction that works everything out again', async () => {
    // 4 × 19L at 150 = 600 and 2 × 13L; PKR 500 cash goes to the water bill
    const sale = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 4 }, { productId: 'R13', qty: 2 }], cash: 500 });
    expect((await get('owner', `/customers/${ids.ali}/points`)).available).toBe(4 * 2 + 2 * 1 + 50);
    const a = await get('admin', `/riders/${ids.rider}/activity?date=${today}`);
    expect(a).toMatchObject({ opening: 0, received: 500, collected: 0, closing: 500, deliveries: 1, r19: 4, r13: 2, billed: sale.bill });
    expect(a.rows[0]).toMatchObject({ id: sale.id, cash: 500, balance: 500, canEdit: true });
    const form = await get('admin', `/deliveries/${sale.id}/correction`);
    expect(form.without).toMatchObject({ water: 0, bottles: 0, depositDue: 0 });
    expect(form.now).toMatchObject({ water: sale.bill - 500, bottles: 4 });

    // really 3 × 19L, 1 empty back and PKR 700
    const body = { items: [{ productId: 'R19', qty: 3 }], empties19: 1, cash: 700 };
    await patch('admin', '/deliveries/' + sale.id, { ...body, reason: 'x' }, 400);
    await patch('rider', '/deliveries/' + sale.id, { ...body, reason: 'Wrong count' }, 403);
    expect(await patch('admin', '/deliveries/' + sale.id, { ...body, reason: 'Rider entered the wrong count' })).toMatchObject({ bill: 450, split: { water: 450, deposit: 250, advance: 0 } });
    const c = await get('owner', '/customers/' + ids.ali), b = await get('owner', `/customers/${ids.ali}/bottles`);
    expect(c.waterBalance).toBe(0);
    expect(b).toMatchObject({ bottles: 2, paid: 250 });
    expect((await get('owner', `/customers/${ids.ali}/points`)).available).toBe(6); // 3 bottles: the bonus is not reached any more
    const after = await get('admin', `/riders/${ids.rider}/activity?date=${today}`);
    expect(after.rows[0]).toMatchObject({ cash: 700, r19: 3, r13: 0, empties: 1, edited: { by: 'admin', reason: 'Rider entered the wrong count' } });
    expect((await get('admin', `/deliveries/${sale.id}/correction`)).history).toHaveLength(1);
    await balanced();
    ids.sale = sale.id;
  });

  it('a correction can split the cash by hand, and is refused when the rider no longer has that cash', async () => {
    const r = await patch('owner', '/deliveries/' + ids.sale, { items: [{ productId: 'R19', qty: 3 }], empties19: 1, cash: 700, depositPart: 0, reason: 'All of it was for water' });
    expect(r.split).toEqual({ water: 450, deposit: 0, advance: 250 });
    await post('admin', '/handovers/collect', { riderId: ids.rider, amount: 5000 }, 400);
    await post('admin', '/handovers/collect', { riderId: ids.rider, amount: 600, note: 'End of round' });
    await patch('owner', '/deliveries/' + ids.sale, { items: [{ productId: 'R19', qty: 3 }], empties19: 1, cash: 500, reason: 'Less cash than that' }, 400);
    const a = await get('owner', `/riders/${ids.rider}/activity?date=${today}`);
    expect(a).toMatchObject({ received: 700, collected: 600, closing: 100 });
  });

  it('empties that were already approved cannot be changed by a correction, but the cash can', async () => {
    const e = await post('rider', '/deliveries', { customerId: ids.ali, empties19: 1, cash: 100 });
    const move = await prisma.bottleMove.findFirstOrThrow({ where: { transactionId: e.id } });
    await prisma.bottleMove.update({ where: { id: move.id }, data: { status: 'POSTED', approvedQty: 1 } });
    await patch('admin', '/deliveries/' + e.id, { items: [], empties19: 2, cash: 100, reason: 'Two empties came back' }, 400);
    await patch('admin', '/deliveries/' + e.id, { items: [], empties19: 1, cash: 150, reason: 'It was PKR 150' });
    expect((await get('owner', `/customers/${ids.ali}/bottles`)).bottles).toBe(1);
    await balanced();
  });

  it('no-QR deliveries: no more cash than the owner allows', async () => {
    await call('put', 'admin', '/setup/rider-rules', { noQrCashLimit: 1 }, 403);
    expect(await call('put', 'owner', '/setup/rider-rules', { noQrCashLimit: 1000 })).toEqual({ noQrCashLimit: 1000 });
    await post('rider', '/deliveries', { noqr: {}, items: [{ productId: 'R19', qty: 1 }], cash: 1001 }, 400);
    ids.noqr = (await post('rider', '/deliveries', { noqr: { name: 'Unknown' }, items: [{ productId: 'R19', qty: 1 }], cash: 150 })).id;
  });

  it('handovers: cash and stock in one list, by date; the owner can send cash; what is in transit is shown', async () => {
    const parties = await get('owner', '/handovers/parties');
    expect(parties.riders).toEqual([{ id: ids.rider, name: 'rider', free: 400 }]); // 700 + 150 + 150 − 600
    expect(parties.cash.map((p: any) => p.role)).toEqual(expect.arrayContaining(['ADMIN', 'BRANCH_REP']));
    const h = await post('rider', '/handovers', { toUserId: ids.admin, amount: 300 });
    await prisma.handover.update({ where: { id: h.id }, data: { createdAt: new Date(Date.now() - 30 * 36e5) } });
    const old = await get('admin', `/handovers?from=${day(-30)}&to=${day(-20)}`);
    expect(old.map((x: any) => x.id)).toEqual([h.id]); // waiting ones are always shown
    expect((await get('admin', `/handovers?from=${today}&to=${today}`))).toHaveLength(2);
    const L = await get('owner', `/ledger/accounts/cash:${ids.rider}?from=${today}&to=${today}`);
    expect(L).toMatchObject({ opening: 0, closing: 400, transit: 300 });
    expect(L.rows.find((r: any) => r.type === 'handover')).toMatchObject({ counterparty: 'Cash with admin', internal: true, credit: 600 });
    expect(L.rows.find((r: any) => r.id === ids.sale)).toMatchObject({ customerId: ids.ali, internal: false });
  });

  it('dashboard: holders without what is in transit, and the total still ties to the ledger', async () => {
    const d = await get('owner', '/dashboard/figures');
    expect(d.holders.find((h: any) => h.name === 'rider')).toMatchObject({ cash: 100, transit: 300, stockNote: 'with admin' });
    expect(d).toMatchObject({ cashInTransit: { amount: 300, count: 1 }, overdue: 1 });
    const cash = await prisma.$queryRaw<{ v: bigint }[]>`SELECT SUM(balance) AS v FROM account_balances WHERE code LIKE 'cash:%' OR code IN ('jazz','bank')`;
    expect(d.total.cash).toBe(Number(cash[0].v));
    expect(d.products.map((p: any) => p.id)).toEqual(['B19', 'B13']);
    expect(d.sales).toMatchObject({ amount: 450, count: 2, litres: 4 * 19 });
    expect(d.month).toMatchObject({ sales: 450, profit: 450 });
    const a = await get('admin', '/dashboard/figures');
    expect(a.month).toEqual(d.month);
    expect(a.holders).toEqual(d.holders);
    expect(a.holders.find((h: any) => h.code === 'jazz')).toBeDefined();
    await get('rep', '/dashboard/figures', 403);
  });

  it('notifications: unread per person; a cancellation is news again', async () => {
    const b = await prisma.offDayBooking.create({ data: { customerId: ids.sara, forDate: toDbDate(day(1)), qty: 2, unitPrice: 200, amount: 400 } });
    expect(await get('admin', '/notifications')).toMatchObject({ unread: 1, rows: [{ id: b.id, state: 'upcoming', rider: 'rider', qty: 2 }] });
    await post('admin', '/notifications/read', { ids: [b.id] });
    expect((await get('admin', '/notifications')).unread).toBe(0);
    expect((await get('owner', '/dashboard')).notifications).toBe(1);
    await prisma.offDayBooking.update({ where: { id: b.id }, data: { status: 'CANCELLED', cancelledAt: new Date(Date.now() + 1000), cancelledBy: 'customer' } });
    expect(await get('admin', '/notifications')).toMatchObject({ unread: 1, rows: [{ state: 'cancelled' }] });
  });

  it('register: every entry with its effect on profit and cash; owner and admin', async () => {
    const r = await get('owner', `/register?from=${today}&to=${today}`);
    expect(r.rows.find((x: any) => x.id === ids.sale)).toMatchObject({ amount: 450, pl: 450, cash: 700, internal: false, branch: 'Model Colony', customer: { id: ids.ali } });
    expect(r.rows.find((x: any) => x.type === 'handover')).toMatchObject({ pl: 0, cash: 0, internal: true });
    await get('admin', '/register'); await get('acct', '/register', 403);
  });

  it('litres by day, area and product; an unallocated no-QR sale counts its litres but no revenue', async () => {
    await post('rep', '/branch/counter-sales', { items: [{ productId: 'OPEN', qty: 10 }], cash: 50 });
    const l = await get('admin', `/reports/litres?from=${today}&to=${today}`);
    expect(l.rows.reduce((s: number, x: any) => s + x.litres, 0)).toBe(4 * 19 + 10);
    expect(l.rows.find((x: any) => x.areaId === 'COUNTER')).toMatchObject({ productId: 'OPEN', litres: 10, sales: 50 });
    expect(l.rows.find((x: any) => x.productId === 'R19')).toMatchObject({ areaId: 'A', qty: 4, sales: 450 });
  });

  it('system vs meter, day by day: a day without a reading waits and carries forward', async () => {
    const start = (await prisma.branch.findUniqueOrThrow({ where: { id: 'MC' } })).meterStart;
    await prisma.branch.update({ where: { id: 'MC' }, data: { meterLossPct: 2 } });
    await prisma.meterReading.create({ data: { branchId: 'MC', date: toDbDate(day(-1)), reading: start + 500, by: 'rep', note: 'Tank washed' } });
    let m = await get('admin', `/reports/meter-daily?from=${day(-1)}&to=${today}`);
    expect(m.rows[0]).toMatchObject({ date: today, branch: 'Model Colony', open: start + 500, sold: 86, close: null, status: 'waiting' });
    expect(m.rows[1]).toMatchObject({ date: day(-1), pumped: 500, sold: 0, diff: 500, allowed: 0, status: 'over', reason: 'Tank washed' });
    await post('owner', '/reports/meter', { branchId: 'MC', reading: start + 500 + 87 });
    m = await get('admin', `/reports/meter-daily?from=${today}&to=${today}`);
    expect(m.rows[0]).toMatchObject({ pumped: 87, sold: 86, diff: 1, pct: 1.2, allowed: 2, status: 'ok', since: null });
    // without yesterday's reading, today's answers for the days since the one before; a missed day is then counted, not waiting
    await prisma.meterReading.deleteMany({ where: { branchId: 'MC', date: toDbDate(day(-1)) } });
    await prisma.meterReading.create({ data: { branchId: 'MC', date: toDbDate(day(-4)), reading: start + 500, by: 'rep' } });
    m = await get('admin', `/reports/meter-daily?from=${today}&to=${today}`);
    expect(m.rows).toMatchObject([{ open: start + 500, pumped: 87, sold: 86, diff: 1, since: day(-3), status: 'ok' }]);
  });

  it('cash flow tree: grouped down to the customer, and opening + net = closing every month', async () => {
    await post('admin', '/expenses', { amount: 100, category: 'exp:fuel', note: 'Bike fuel' });
    const t = await get('owner', '/reports/cash-tree');
    expect(t.months).toHaveLength(12);
    t.months.forEach((_: any, i: number) => expect(t.opening[i] + t.net[i]).toBe(t.closing[i]));
    const area = t.moneyIn.children.find((n: any) => n.label === 'Delivery').children;
    expect(area.find((n: any) => n.label !== 'No area').children[0]).toMatchObject({ total: 850 }); // Ali: 700 + 150
    expect(area.find((n: any) => n.label === 'No area').children[0].label).toMatch(/not yet allocated/);
    expect(t.moneyIn.children.find((n: any) => n.label.startsWith('Branch')).children[0]).toMatchObject({ label: 'Walk-in customers', total: 50 });
    expect(t.moneyOut.children[0]).toMatchObject({ label: 'Expenses', total: 100, children: [{ label: 'Fuel' }] });
    const cf = await get('owner', '/reports/cashflow');
    expect(cf.closing[11]).toBe(t.closing[11]);
    await get('admin', '/reports/cash-tree'); await get('acct', '/reports/cash-tree', 403);
  });

  it('customers table: filters, search by address, sorting, pages and the money owed', async () => {
    const all = await get('admin', '/customers/table?sort=name&dir=desc');
    expect(all.rows.map((c: any) => c.name)).toEqual(['Sara Khan', 'Ali Raza']);
    expect(all.rows[1]).toMatchObject({ salesPerson: 'Hina', bottles: 1, joinedOn: today, points: 6 });
    expect(all.rows[1].total).toBe(all.rows[1].water + all.rows[1].deposit);
    expect((await get('admin', '/customers/table?q=street 2')).rows[0].name).toBe('Ali Raza');
    expect((await get('admin', '/customers/table?sales=none')).rows.map((c: any) => c.name)).toEqual(['Sara Khan']);
    expect((await get('admin', '/customers/table?statuses=DEACTIVATED')).total).toBe(0);
    expect(await get('admin', '/customers/table?take=1&skip=1')).toMatchObject({ total: 2, rows: [expect.anything()] });
    await get('admin', '/customers/table?statuses=NOPE', 400);
  });

  it('ledger adjustment: owner only, never below what is there, and it shows as internal', async () => {
    await post('admin', '/ledger/adjust', { holder: 'jazz', dir: 'in', amount: 10, note: 'Bank interest' }, 403);
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.rider, dir: 'out', amount: 101, note: 'Lost on the way' }, 400); // 300 of the 400 is in transit
    await post('owner', '/ledger/adjust', { holder: 'exp:fuel', dir: 'in', amount: 10, note: 'Not a cash account' }, 400);
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.rider, dir: 'out', amount: 40, note: 'Torn note' });
    const L = await get('owner', `/ledger/accounts/cash:${ids.rider}`);
    expect(L.closing).toBe(360);
    expect(L.rows[0]).toMatchObject({ type: 'adjust', internal: true, credit: 40 });
  });

  it('day close: the overview lists what is left, and closing refuses for the same reasons', async () => {
    let o = await get('admin', '/day-close/overview');
    const state = (k: string) => o.checks.find((c: any) => c.key === k);
    expect(state('noqr')).toMatchObject({ ok: false }); expect(state('rep:' + ids.rep)).toMatchObject({ ok: false, state: 'Not closed yet' });
    expect(o.undelivered.map((u: any) => u.customer.name)).toEqual(['Sara Khan']);
    await post('admin', '/day-close', { date: today }, 400);
    await post('owner', `/noqr/${ids.noqr}/allocate`, { customerId: ids.sara });
    await post('admin', '/visits', { customerId: ids.sara, code: 'not-home' });
    expect((await post('admin', '/day-close', { date: today }, 400)).message).toMatch(/rep has not closed/);
    const rep = await get('rep', '/branch/close');
    await post('rep', '/day-close', { date: today, counts: { cash: 50, stock: Object.fromEntries((rep.stock ?? []).map((s: any) => [s.productId, s.expected])), meter: 1e7, meterReason: 'Meter was replaced' } });
    o = await get('admin', '/day-close/overview');
    expect(o.checks.every((c: any) => c.ok)).toBe(true);
    expect(o.explained).toHaveLength(1);
    const cash = o.counts.find((c: any) => c.key === 'cash').expected; // 600 collected − 100 fuel
    expect(cash).toBe(500);
    const stock = Object.fromEntries(o.counts.filter((c: any) => !c.money).map((c: any) => [c.key, c.expected]));
    await post('admin', '/day-close', { date: today, counts: { cash: 480, stock: {} } }, 400); // bottles not counted
    expect((await post('admin', '/day-close', { date: today, counts: { cash: 480, stock } })).shortage).toBe(-20);
    o = await get('owner', '/day-close/overview');
    expect(o.others.find((r: any) => r.role === 'admin')).toMatchObject({ closed: true, who: 'admin', last: { date: today } });
    // locked: the rider's entry can no longer be corrected, until the owner reopens the day
    await patch('owner', '/deliveries/' + ids.sale, { items: [], empties19: 0, cash: 700, reason: 'After the close' }, 400);
    expect((await get('owner', `/riders/${ids.rider}/activity`)).rows.some((r: any) => r.canEdit)).toBe(false);
    await post('owner', '/day-close/reopen', { role: 'admin', date: today, reason: 'One more correction' });
    await balanced();
  });

  it('delivery plan and deactivated customers', async () => {
    const p = await get('admin', '/reports/delivery-plan');
    expect(p.date).toBe(day(1));
    expect(p.areas[0]).toMatchObject({ id: 'A', rider: 'rider' });
    expect(p.areas[0].stops.find((s: any) => s.name === 'Ali Raza')).toMatchObject({ usual: 3 });
    await post('owner', `/customers/${ids.sara}/deactivate`, { reason: 'Moved to another city' });
    expect(await get('admin', '/reports/deactivated')).toMatchObject([{ name: 'Sara Khan', bottles: 1, reason: 'Moved to another city', deactivatedOn: today }]);
    expect((await get('admin', '/reports/delivery-plan')).areas[0].stops).toHaveLength(1);
  });

  it('setup: expense categories', async () => {
    const list = await post('owner', '/setup/expense-categories', { name: 'Vehicle washing' }), mine = list.find((c: any) => c.name === 'Vehicle washing');
    expect(mine).toMatchObject({ code: 'exp:vehicle-washing', canDelete: true });
    await post('owner', '/setup/expense-categories', { name: 'vehicle WASHING' }, 400);
    await post('admin', '/setup/expense-categories', { name: 'Tea' }, 403);
    await post('admin', '/expenses', { amount: 50, category: mine.code, note: 'Bike wash' });
    await del('owner', '/setup/expense-categories/' + mine.id, 400);
    await patch('owner', '/setup/expense-categories/' + mine.id, { name: 'Washing', active: false });
    await post('admin', '/expenses', { amount: 50, category: mine.code, note: 'Bike wash' }, 400); // switched off
    expect((await get('owner', '/setup/expense-categories')).find((c: any) => c.id === mine.id)).toMatchObject({ name: 'Washing', spentThisMonth: 50 });
    await patch('owner', '/setup/expense-categories/shortage', { active: false }, 400);
  });

  it('setup: products, store items and sales people can be deleted only while unused', async () => {
    await post('owner', '/setup/products', { id: 'R05', name: '5L refill', kind: 'BOTTLE', litres: 5 });
    expect((await get('owner', '/setup/products')).find((p: any) => p.id === 'R05')).toMatchObject({ revenueAccountCode: 'rev:bottles' });
    await post('owner', '/setup/products', { id: 'R05', name: 'Again', kind: 'BOTTLE' }, 400);
    await del('owner', '/setup/products/R19', 400);
    await del('owner', '/setup/products/R05');
    const item = await post('owner', '/store/items', { name: 'Pump', pay: 'cash', cashPrice: 500 });
    const o = await prisma.storeOrder.create({ data: { customerId: ids.ali, itemId: item.id, itemName: 'Pump', pay: 'cash', cash: 500 } });
    await del('owner', '/store/items/' + item.id, 400);
    await prisma.storeOrder.delete({ where: { id: o.id } });
    await del('owner', '/store/items/' + item.id);
    await del('owner', '/setup/sales-people/' + ids.sales, 400);
    expect((await patch('owner', '/customers/' + ids.ali, { salesPersonId: null })).salesPerson).toBeUndefined();
    expect(await del('owner', '/setup/sales-people/' + ids.sales)).toEqual([]);
  });

  it('setup: the data check finds and recreates a missing account', async () => {
    await prisma.user.create({ data: { name: 'No account', phone: '03339990000', role: 'RIDER', branchId: 'MC' } });
    const d = await get('owner', '/setup/data');
    expect(d.checks.find((c: any) => c.key === 'staff').count).toBe(1);
    expect(d.checks.find((c: any) => c.key === 'balance').count).toBe(0);
    expect((await post('owner', '/setup/data/repair')).repaired).toBe(1);
    expect((await get('owner', '/setup/data')).checks.every((c: any) => !c.count)).toBe(true);
    await get('admin', '/setup/data'); await post('admin', '/setup/data/repair', {}, 403);
  });
});
