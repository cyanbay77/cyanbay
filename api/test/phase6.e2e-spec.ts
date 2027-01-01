// Phase 6 end-to-end tests: the branch rep's flows (stock sales, collections, corrections, handovers of cash and stock, day close with counts).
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
import { BottlesService } from '../src/bottles/bottles.service';
import { PrismaService } from '../src/common/prisma.service';
import { todayPk } from '../src/common/dates';

describe('Phase 6: branch rep', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const today = todayPk();
  const tok: Record<string, string> = {}, ids: Record<string, string> = {};
  const auth = (k: string) => ({ Authorization: 'Bearer ' + tok[k] });
  const post = (k: string, url: string, body: object, code = 201) => http.post(url).set(auth(k)).send(body).expect(code);
  const get = async (k: string, url: string) => (await http.get(url).set(auth(k)).expect(200)).body;
  const patch = (k: string, id: string, body: object, code = 200) => http.patch('/branch/entries/' + id).set(auth(k)).send(body).expect(code);
  const balance = async (code: string) => { const a = await prisma.transactionLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };
  const stock = async (holder: string, id: string) => (await get('owner', '/stock')).places.find((p: any) => p.holder === holder).items.find((i: any) => i.productId === id);
  const entry = async (ref: string) => (await get('rep', '/branch/entries')).rows.find((r: any) => r.ref === ref);
  async function staff(key: string, phone: string, role: any, branchId: string | null = null) {
    const hash = await argon2.hash('pass-123');
    const u = await prisma.user.upsert({ where: { phone }, update: { passwordHash: hash, mustSetPassword: false }, create: { phone, name: key, role, branchId, passwordHash: hash, mustSetPassword: false } });
    if (role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + key, type: 'ASSET', userId: u.id } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken; ids[key] = u.id;
  }
  async function customer(key: string, phone: string, data: object = {}) {
    const c = (await post('owner', '/customers', { name: key, phone, areaId: 'A' })).body;
    await prisma.customer.update({ where: { id: c.id }, data });
    ids[key] = c.id; ids[key + '#'] = c.number;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    await prisma.branch.create({ data: { id: 'B2', name: 'Second branch' } });
    await staff('owner', '03000000000', 'OWNER'); await staff('admin', '03301110001', 'ADMIN'); await staff('acct', '03301110002', 'ACCOUNTANT');
    await staff('rep', '03301110003', 'BRANCH_REP', 'MC'); await staff('rep2', '03301110004', 'BRANCH_REP', 'B2');
    await customer('ali', '03471110001'); await customer('debtor', '03471110002', { creditLimit: 500 }); await customer('gone', '03471110003', { status: 'DEACTIVATED' });
  });
  afterAll(async () => app && app.close());

  it('home: branch, prices, stock; only a branch rep gets it', async () => {
    const h = await get('rep', '/branch/home');
    expect(h.branch.name).toBe('Model Colony');
    expect(h.cash).toEqual({ balance: 0, inTransit: 0, inHand: 0 });
    expect(h.products.map((p: any) => [p.id, p.group, p.price, p.stock])).toEqual([['R19', 'refill', 120, null], ['R13', 'refill', 90, null], ['OPEN', 'refill', 5, null], ['B19', 'sell', 1200, 0], ['B13', 'sell', 900, 0], ['CAP', 'sell', 10, null]]);
    await http.get('/branch/home').set(auth('admin')).expect(403);
  });

  it('a blocked location stops entries until it is shared again', async () => {
    await post('rep', '/branch/location', { status: 'BLOCKED' });
    const r = await post('rep', '/branch/counter-sales', { items: [{ productId: 'R19', qty: 1 }], cash: 120 }, 403);
    expect(r.body.message).toMatch(/Location is blocked/);
    await post('rep', '/branch/location', { status: 'ON' }, 400);
    await post('rep', '/branch/location', { status: 'ON', lat: 24.88, lng: 67.17, accuracy: 12.4 });
    expect(await prisma.staffLocation.findUnique({ where: { userId: ids.rep } })).toMatchObject({ status: 'ON' });
    expect((await get('owner', '/reports/map')).staff).toBeUndefined();
  });

  it('stock: owner buys, sends it to the branch, the rep accepts; it cannot be sold before that', async () => {
    await post('owner', '/stock/purchases', { items: [{ productId: 'B19', qty: 50, cost: 700 }, { productId: 'B13', qty: 20, cost: 0 }], paidFrom: 'bank' });
    expect(await balance('exp:stock')).toBe(35000);
    await post('admin', '/stock/purchases', { items: [{ productId: 'B19', qty: 1, cost: 1 }] }, 403);
    await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: 51 }] }, 400);
    const h = (await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: 10 }, { productId: 'B13', qty: 5 }] })).body;
    expect(await stock('MB', 'B19')).toMatchObject({ qty: 50, inTransit: 10, free: 40 });
    await post('rep', '/branch/counter-sales', { items: [{ productId: 'B19', qty: 1 }], cash: 1200 }, 400);
    await post('admin', `/handovers/${h.id}/accept`, {}, 403);
    expect((await get('rep', '/branch/home')).toAccept).toBe(1);
    await post('rep', `/handovers/${h.id}/accept`, {});
    await post('rep', `/handovers/${h.id}/accept`, {}, 400);
    expect(await stock('MB', 'B19')).toMatchObject({ qty: 40, inTransit: 0 });
    expect(await stock('MC', 'B19')).toMatchObject({ qty: 10, free: 10 });
    const seen = (await get('admin', '/stock')).places.map((p: any) => p.holder);
    expect(seen).toContain('MB'); expect(seen).toContain('ADM');
    await http.get('/stock/B2/ledger').set(auth('rep')).expect(403);
  });

  it('sells bottles from stock: walk-in pays exactly, customer pays part; refills and bottles are separate entries', async () => {
    await post('rep', '/branch/counter-sales', { items: [{ productId: 'B19', qty: 1 }], cash: 1000 }, 400);
    await post('rep', '/branch/counter-sales', { items: [{ productId: 'B19', qty: 1 }, { productId: 'R19', qty: 1 }], cash: 1320 }, 400);
    const a = (await post('rep', '/branch/counter-sales', { items: [{ productId: 'B19', qty: 1 }, { productId: 'CAP', qty: 2 }], cash: 1220 })).body;
    expect(a.bill).toBe(1220);
    await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'B13', qty: 1 }], cash: 500 });
    expect(await balance('ar:' + ids.ali)).toBe(400);
    expect(await balance('rev:goods')).toBe(-2120);
    expect((await stock('MC', 'B19')).qty).toBe(9);
    const r = await post('rep', '/branch/counter-sales', { items: [{ productId: 'B19', qty: 10 }], cash: 12000 }, 400);
    expect(r.body.message).toBe('Only 9 × 19L bottle in stock.');
    const l = await get('rep', '/branch/stock-ledger');
    expect(l.closing).toEqual({ B19: 9, B13: 4 }); expect(l.rows.map((x: any) => x.type)).toEqual(['stockHandover', 'bottleSale', 'bottleSale']);
  });

  it('refill price is the branch price less the customer discount; cash is limited to the bill plus the allowed amount', async () => {
    await post('owner', `/customers/${ids.ali}/discounts`, { effectiveFrom: today, prices: { R19: 20 }, reason: 'Regular customer' });
    await post('owner', `/customers/${ids.ali}/discounts`, { effectiveFrom: today, prices: { B19: 20 }, reason: 'Regular customer' }, 400);
    const v = await get('rep', '/branch/customers/' + encodeURIComponent(ids['ali#']));
    expect(v.rates).toMatchObject({ R19: 100, R13: 90, B19: 1200 }); expect(v.blocked).toBeNull();
    const s = (await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'R19', qty: 2 }], cash: 100 })).body;
    expect(s.bill).toBe(200);
    expect(await balance('ar:' + ids.ali)).toBe(500);
    await post('rep', '/branch/payments', { customerId: ids.ali, amount: 5501 }, 400);
    const p = (await post('rep', '/branch/payments', { customerId: ids.ali, amount: 600, clientId: 'pay-1' })).body;
    expect(p.split).toEqual({ water: 500, deposit: 0, advance: 100 });
    expect((await post('rep', '/branch/payments', { customerId: ids.ali, amount: 600, clientId: 'pay-1' })).body.duplicate).toBe(true);
    expect(await balance('ar:' + ids.ali)).toBe(-100);
  });

  it('open litres: the charged refill can move by PKR 10; cash collected is separate', async () => {
    await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'R19', qty: 1 }], cash: 100, bill: 110 }, 400);
    await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'OPEN', qty: 10 }], cash: 0, bill: 61 }, 400);
    const open = await balance('rev:open'), ar = await balance('ar:' + ids.ali);
    const s = (await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'R19', qty: 2 }, { productId: 'OPEN', qty: 10 }], cash: 40, bill: 260 })).body;
    expect(s.bill).toBe(260); // 2 × 100 + 10 × 5 = 250, charged 260
    const t = await prisma.transaction.findUniqueOrThrow({ where: { ref: s.ref } });
    expect(t.data).toMatchObject({ bill: 260, listBill: 250, adjust: 10, cash: 40 });
    expect(await balance('rev:open')).toBe(open - 60);
    expect(await balance('ar:' + ids.ali)).toBe(ar + 220);
    await post('rep', '/branch/counter-sales', { items: [{ productId: 'OPEN', qty: 10 }], cash: 50, bill: 60 }, 400);
    const w = (await post('rep', '/branch/counter-sales', { items: [{ productId: 'OPEN', qty: 10 }], cash: 60, bill: 60 })).body;
    expect(w.bill).toBe(60);
    const e = await entry(s.ref);
    await patch('rep', e.id, { items: [{ productId: 'R19', qty: 2 }, { productId: 'OPEN', qty: 10 }], cash: 40, bill: 240 });
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: e.id } })).data).toMatchObject({ bill: 240, listBill: 250, adjust: -10 });
  });

  it('over the credit limit or deactivated: no sale, payment still taken; customer and owner are told once', async () => {
    await post('rep', '/branch/counter-sales', { customerId: ids.debtor, items: [{ productId: 'R19', qty: 5 }], cash: 0 });
    for (let i = 0; i < 2; i++) await post('rep', '/branch/counter-sales', { customerId: ids.debtor, items: [{ productId: 'R19', qty: 1 }], cash: 120 }, 400);
    await post('rep', '/branch/blocked-sales', { customerId: ids.debtor });
    expect(await prisma.notification.count({ where: { customerId: ids.debtor, text: { startsWith: 'Due to your overdue balance' } } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'Sale refused: over the credit limit' } })).toBe(1);
    await post('rep', '/branch/payments', { customerId: ids.debtor, amount: 600 });
    await post('rep', '/branch/counter-sales', { customerId: ids.debtor, items: [{ productId: 'R19', qty: 1 }], cash: 120 });
    await post('rep', '/branch/counter-sales', { customerId: ids.gone, items: [{ productId: 'R19', qty: 1 }], cash: 120 }, 400);
    await post('rep', '/branch/rentals', { customerId: ids.gone, qty: 1 }, 400);
    await post('rep', '/branch/payments', { customerId: ids.gone, amount: 50 });
  });

  it('rented bottles: no more can come back than the customer has', async () => {
    await post('rep', '/branch/rentals', { customerId: ids.ali, qty: 2, cash: 2000 });
    await post('rep', '/branch/rental-returns', { customerId: ids.ali, qty: 3 }, 400);
    await post('rep', '/branch/rental-returns', { customerId: ids.ali, qty: 1 });
    await post('rep', '/branch/rental-returns', { customerId: ids.ali, qty: 2 }, 400); // one is waiting for approval
  });

  it('cash give: only the deposit released by an approved return, never more than the cash held', async () => {
    await customer('sara', '03471110004', { name: 'Sara Ahmed' });
    const view = () => get('rep', '/branch/customers/' + ids['sara#']), id = ids.sara;
    await post('rep', '/branch/rentals', { customerId: id, qty: 3, cash: 3001 }, 400);
    await post('rep', '/branch/rentals', { customerId: id, qty: 3, cash: 0 });
    expect(await view()).toMatchObject({ bottles: 3, depositDue: 3000 });
    // the deposit counts in what can be collected
    await post('rep', '/branch/payments', { customerId: id, amount: 8001 }, 400);
    expect((await post('rep', '/branch/payments', { customerId: id, amount: 3000 })).body.split).toEqual({ water: 0, deposit: 3000, advance: 0 });
    await post('rep', '/branch/refunds', { customerId: id, amount: 1 }, 400);
    // waiting for approval: nothing can be given, and a refused return saves nothing
    await post('rep', '/branch/rental-returns', { customerId: id, qty: 2, cash: 2000 }, 400);
    expect((await view()).returnsWaiting).toBe(0);
    const back = { customerId: id, qty: 2, cash: 0, clientId: 'back-1' };
    await post('rep', '/branch/rental-returns', back);
    expect((await post('rep', '/branch/rental-returns', back)).body.duplicate).toBe(true);
    expect((await view()).returnsWaiting).toBe(2);
    expect((await post('rep', '/branch/refunds', { customerId: id, amount: 2000 }, 400)).body.message).toMatch(/no wallet balance|once the owner or admin approves/);
    const move = await prisma.bottleMove.findFirstOrThrow({ where: { customerId: id, status: 'PENDING' } });
    await app.get(BottlesService).decide({ kind: 'staff', id: ids.owner, name: 'Owner', role: 'OWNER' } as any, move.id, 2, null);
    expect((await view()).depositDue).toBe(-2000);
    const cash = await balance('cash:' + ids.rep);
    await post('rep', '/branch/refunds', { customerId: id, amount: 2001 }, 400);
    const r = (await post('rep', '/branch/refunds', { customerId: id, amount: 1500, clientId: 'give-1' })).body;
    expect((await post('rep', '/branch/refunds', { customerId: id, amount: 1500, clientId: 'give-1' })).body.duplicate).toBe(true);
    expect(await balance('cash:' + ids.rep)).toBe(cash - 1500);
    expect(await entry(r.ref)).toMatchObject({ type: 'refund', amount: 1500, move: -1500, edit: null });
    // with a new return, cash can pay what the earlier approval left
    const b = (await post('rep', '/branch/rental-returns', { customerId: id, qty: 1, cash: 500 })).body;
    expect(b.refundRef).toBeTruthy();
    expect(await view()).toMatchObject({ depositDue: 0, returnsWaiting: 1 });
    const h = (await post('rep', '/handovers', { toUserId: ids.owner, amount: (await get('rep', '/branch/home')).cash.inHand })).body;
    const last = await prisma.bottleMove.findFirstOrThrow({ where: { customerId: id, status: 'PENDING' } });
    await app.get(BottlesService).decide({ kind: 'staff', id: ids.owner, name: 'Owner', role: 'OWNER' } as any, last.id, 1, null);
    expect((await post('rep', '/branch/refunds', { customerId: id, amount: 1000 }, 400)).body.message).toMatch(/You hold only PKR 0/);
    await post('rep', `/handovers/${h.id}/cancel`, {});
  });

  it('cash give: wallet advance is paid out, the wallet never goes below 0, and the cash-up amount is applied in full', async () => {
    await customer('wallet', '03471110005', { name: 'Wallet Khan', overpayLimit: 5000 });
    const view = () => get('rep', '/branch/customers/' + ids['wallet#']), id = ids.wallet;
    await post('rep', '/branch/location', { status: 'ON', lat: 24.88, lng: 67.17, accuracy: 12 });
    await post('rep', '/branch/payments', { customerId: id, amount: 500 });
    expect(await view()).toMatchObject({ waterBalance: -500, depositDue: 0 });
    expect(await balance('ar:' + id)).toBe(-500);
    await post('rep', '/branch/refunds', { customerId: id, amount: 501 }, 400);
    expect(await balance('ar:' + id)).toBe(-500);
    const cash = await balance('cash:' + ids.rep);
    const r = (await post('rep', '/branch/refunds', { customerId: id, amount: 200, clientId: 'wallet-1' })).body;
    expect(r.split).toEqual({ deposit: 0, advance: 200 });
    expect(r.walletAfter).toBe(300);
    expect((await post('rep', '/branch/refunds', { customerId: id, amount: 200, clientId: 'wallet-1' })).body.duplicate).toBe(true);
    expect(await balance('ar:' + id)).toBe(-300);
    expect(await balance('cash:' + ids.rep)).toBe(cash - 200);
    expect(await view()).toMatchObject({ waterBalance: -300 });
    await post('rep', '/branch/refunds', { customerId: id, amount: 300 });
    expect(await view()).toMatchObject({ waterBalance: 0, depositDue: 0 });
    expect((await post('rep', '/branch/refunds', { customerId: id, amount: 1 }, 400)).body.message).toMatch(/no wallet balance|cannot go below PKR 0/);
    expect(await balance('ar:' + id)).toBe(0);
  });

  it('customer search: names in any order, numbers without the dash, +92 mobiles', async () => {
    const find = async (q: string) => (await get('rep', '/customers?q=' + encodeURIComponent(q))).rows.map((r: any) => r.name);
    const n = ids['sara#'].slice(3);
    for (const q of ['sara', 'ahmed  sara', 'CB' + n, 'cb ' + n, ids['sara#'], n, '+92 347 1110004', '0092-3471110004', '923471110004', '0347-1110004']) expect(await find(q)).toEqual(['Sara Ahmed']);
    expect(await find('sara khan')).toEqual([]);
  });

  it('expense: counter categories only, never more than the cash held', async () => {
    expect((await get('rep', '/expense-categories')).map((c: any) => c.code).sort()).toEqual(['exp:filters', 'exp:fuel', 'exp:meals', 'exp:repairs', 'exp:utilities']);
    await post('rep', '/branch/expenses', { amount: 999999, category: 'exp:fuel', note: 'Too much' }, 400);
    await post('rep', '/branch/expenses', { amount: 100, category: 'exp:meals', note: 'Lunch' });
  });

  it('edits his own entry the same day: same number and time, money, stock and points worked out again, history kept', async () => {
    const cash = await balance('cash:' + ids.rep), before = (await stock('MC', 'B19')).qty;
    const s = (await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'B19', qty: 3 }], cash: 3600 })).body;
    const e = await entry(s.ref);
    await patch('rep', e.id, { items: [{ productId: 'B19', qty: 1 }], cash: 1200 });
    expect((await stock('MC', 'B19')).qty).toBe(before - 1);
    expect(await balance('cash:' + ids.rep)).toBe(cash + 1200);
    const after = await entry(s.ref);
    expect(after).toMatchObject({ id: e.id, createdAt: e.createdAt, amount: 1200, edited: true, move: 1200 });
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: e.id } }) as any).data.history[0]).toMatchObject({ amount: 3600, by: 'rep' });
    expect(await prisma.auditLog.count({ where: { action: 'Entry edited', target: s.ref } })).toBe(1);
    // moved to a walk-in: the customer's account no longer has it
    const ar = await balance('ar:' + ids.ali);
    await patch('rep', e.id, { customerId: null }); expect(await balance('ar:' + ids.ali)).toBe(ar);
    await patch('rep', e.id, { items: [{ productId: 'B19', qty: 500 }], cash: 600000 }, 400);
    expect((await stock('MC', 'B19')).qty).toBe(before - 1); // refused edits change nothing
    const w = (await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'R19', qty: 4 }], cash: 400 })).body, we = await entry(w.ref);
    await patch('rep', we.id, { items: [{ productId: 'R19', qty: 2 }], cash: 200 });
    expect((await prisma.pointsEntry.findMany({ where: { txId: we.id } })).map((p) => p.pts)).toEqual([2]);
    await patch('rep2', we.id, { cash: 0 }, 404);
    const all = await prisma.transactionLine.aggregate({ _sum: { debit: true, credit: true } }); expect(all._sum.debit).toBe(all._sum.credit);
  });

  it('cash handover: in transit until accepted, then cannot be spent twice; other reps and JazzCash can receive it', async () => {
    const p = await get('rep', '/handovers/parties');
    expect(p.cash.map((x: any) => x.name).sort()).toEqual(['Owner', 'admin', 'rep2']); expect(p.accounts.map((x: any) => x.id)).toEqual(['jazz', 'bank']); expect(p.stock.map((x: any) => x.holder).sort()).toEqual(['ADM', 'B2', 'MB']);
    const free = (await get('rep', '/branch/home')).cash.inHand;
    const h = (await post('rep', '/handovers', { toUserId: ids.rep2, amount: free })).body;
    expect((await get('rep', '/branch/home')).cash).toEqual({ balance: free, inTransit: free, inHand: 0 });
    await post('rep', '/branch/expenses', { amount: 10, category: 'exp:meals', note: 'Tea' }, 400);
    await post('rep', '/handovers', { toUserId: ids.owner, amount: 1 }, 400);
    await post('rep', `/handovers/${h.id}/cancel`, {});
    const a = (await post('rep', '/handovers', { toUserId: ids.rep2, amount: 300 })).body;
    await post('rep2', `/handovers/${a.id}/accept`, {}); expect(await balance('cash:' + ids.rep2)).toBe(300);
    await post('rep', '/handovers', { toAccount: 'jazz', amount: 200 }, 400);
    await post('admin', '/handovers', { toAccount: 'jazz', tid: 'T1234', amount: 1 }, 400);
    const j = (await post('rep', '/handovers', { toAccount: 'jazz', tid: 'T1234', amount: 200 })).body;
    expect((await get('acct', '/dashboard')).handovers).toBe(1);
    const jazz = await balance('jazz'), row = (await get('acct', '/handovers?status=OPEN'))[0];
    expect(row).toMatchObject({ to: 'JazzCash account · 0332 2683353', tid: 'T1234', canAccept: true });
    await post('admin', `/handovers/${j.id}/accept`, {}, 403);
    await post('acct', `/handovers/${j.id}/accept`, {}); expect(await balance('jazz')).toBe(jazz + 200);
    const st = (await post('rep', '/handovers', { kind: 'STOCK', toHolder: 'ADM', items: [{ productId: 'B13', qty: 2 }] })).body;
    await post('admin', `/handovers/${st.id}/accept`, {}); expect((await stock('ADM', 'B13')).qty).toBe(2);
  });

  it('entries and ledger add up to the cash held', async () => {
    const e = await get('rep', '/branch/entries'), l = await get('rep', '/branch/ledger'), cash = await balance('cash:' + ids.rep);
    expect(e.rows[0].balance).toBe(cash); expect(l.closing).toBe(cash); expect(l.opening + l.rows.reduce((s: number, r: any) => s + r.move, 0)).toBe(cash);
    await http.get('/branch/ledger?from=2099-01-01&to=2020-01-01').set(auth('rep')).expect(400);
  });

  it('close day: counts cash, stock and the meter; needs a reason above the accepted meter difference; locks edits but not handovers', async () => {
    const i = await get('rep', '/branch/close'), s = await entry((await get('rep', '/branch/entries')).rows.find((r: any) => r.edit).ref);
    const sent = (await post('rep', '/handovers', { toUserId: ids.owner, amount: 100 })).body, book = i.cash.inHand - 100;
    const mine = async () => (await get('rep', '/branch/stock-ledger')).rows.filter((r: any) => r.type === 'bottleSale').map((r: any) => r.locked);
    expect((await mine()).length).toBeGreaterThan(0); expect(await mine()).not.toContain(true);
    const counts = { cash: book, stock: { B19: i.stock[0].expected - 1, B13: i.stock[1].expected }, meter: i.meter.open + i.meter.sold };
    await post('rep', '/day-close', { date: today, counts: { ...counts, stock: undefined } }, 400);
    await post('rep', '/day-close', { date: today, counts: { ...counts, meter: i.meter.lowest - 1 } }, 400);
    const r = await post('rep', '/day-close', { date: today, counts: { ...counts, meter: counts.meter + 500 } }, 400);
    expect(r.body.message).toMatch(/\+500 L is more than the accepted/);
    await post('rep', '/day-close', { date: today, counts: { ...counts, meter: counts.meter + 500, meterReason: 'Tank washed today' } });
    const c = (await get('rep', '/branch/close')); expect(c.closed).toBe(true); expect(c.counts.stock.B19).toMatchObject({ counted: i.stock[0].expected - 1, expected: i.stock[0].expected }); expect(c.counts.meter).toMatchObject({ diff: 500, reason: 'Tank washed today' });
    expect((await prisma.meterReading.findFirstOrThrow({ where: { branchId: 'MC' } })).reading).toBe(counts.meter + 500);
    expect(await mine()).not.toContain(false); // the inventory ledger shows them as locked
    await patch('rep', s.id, { cash: 1 }, 400);
    await post('rep', '/branch/counter-sales', { items: [{ productId: 'R19', qty: 1 }], cash: 120 }, 423);
    await post('owner', `/handovers/${sent.id}/accept`, {}); expect(await balance('cash:' + ids.rep)).toBe(book);
    const h = (await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: 2 }] })).body;
    await post('rep', `/handovers/${h.id}/accept`, {}); expect((await stock('MC', 'B19')).qty).toBe(i.stock[0].expected + 2);
    await post('owner', '/stock/adjustments', { holder: 'MC', productId: 'B19', qty: -1, reason: 'One broken' }, 201); expect((await stock('MC', 'B19')).qty).toBe(i.stock[0].expected + 1);
    const o = (await get('owner', '/day-close/status')); expect(JSON.stringify(o)).toContain('Tank washed today');
  });

  it('store: items and the orders waiting for delivery', async () => { const s = await get('rep', '/branch/store'); expect(s).toMatchObject({ orders: [] }); expect(Array.isArray(s.items)).toBe(true); });
});
