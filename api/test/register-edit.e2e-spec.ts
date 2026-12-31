// Owner corrections of Register entries: same TX number, blocked linked cases, closed days and safety checks.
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

describe('Register edits by the owner', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const today = todayPk(), everyDay = [0, 1, 2, 3, 4, 5, 6];
  const tok: Record<string, string> = {}, ids: Record<string, string> = {};
  const call = (m: 'get' | 'post' | 'patch', who: string, path: string, body?: object, code?: number) => {
    const r = http[m](path).set({ Authorization: 'Bearer ' + tok[who] });
    return (body ? r.send(body) : r).expect(code ?? (m === 'post' ? 201 : 200)).then((x: any) => x.body);
  };
  const get = (who: string, path: string, code?: number) => call('get', who, path, undefined, code);
  const post = (who: string, path: string, body: object = {}, code?: number) => call('post', who, path, body, code);
  const patch = (who: string, path: string, body: object, code?: number) => call('patch', who, path, body, code);
  const tx = (ref: string) => prisma.transaction.findUniqueOrThrow({ where: { ref } });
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
    await staff('owner', '03000000000', 'OWNER', 'MB'); await staff('admin', '03001112222', 'ADMIN');
    await staff('rider', '03301112222', 'RIDER'); await staff('rep', '03307778888', 'BRANCH_REP'); await staff('acct', '03005556666', 'ACCOUNTANT', null);
    await patch('owner', '/setup/areas/A', { riderId: ids.rider, deliveryDays: everyDay });
    await post('owner', '/setup/areas/A/prices', { effectiveFrom: today, prices: { R19: 150, R13: 110, OPEN: 6, OFF: 50, DEP: 1000, B19: 1200, CAP: 10 } });
    const c = await post('owner', '/customers', { name: 'Ali Raza', phone: '03471110001', areaId: 'A', creditLimit: 20000, overpayLimit: 5000 });
    ids.ali = c.id;
    await http.post('/auth/customer/first-password').send({ phone: '03471110001', temporaryPassword: c.temporaryPassword, newPassword: 'cust-1234' }).expect(200);
    tok.cust = (await http.post('/auth/customer/login').send({ phone: '03471110001', password: 'cust-1234' }).expect(200)).body.accessToken;
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.rep, dir: 'in', amount: 5000, note: 'Opening cash' });
    await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.owner, dir: 'in', amount: 20000, note: 'Opening cash' });
    await post('owner', '/ledger/adjust', { holder: 'bank', dir: 'in', amount: 10000, note: 'Opening bank' });
    await post('owner', '/stock/purchases', { items: [{ productId: 'B19', qty: 20, cost: 0 }] });
    const send = await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: 10 }] });
    await post('rep', `/handovers/${send.id}/accept`);
  });
  afterAll(async () => app && app.close());

  it('only the owner edits from the Register; the admin is refused', async () => {
    const sale = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 2 }], cash: 300 });
    ids.sale = sale.id; ids.saleRef = sale.ref;
    await get('admin', `/register/${sale.id}/edit`, 403);
    await patch('admin', `/register/${sale.id}`, { items: [{ productId: 'R19', qty: 1 }], empties19: 0, cash: 300, reason: 'Admin tried' }, 403);
    const form = await get('owner', `/register/${sale.id}/edit`);
    expect(form).toMatchObject({ ref: sale.ref, kind: 'delivery', blocked: null, cash: 300 });
  });

  it('a delivery keeps its TX number, original prices and updates the statement', async () => {
    await post('owner', `/customers/${ids.ali}/prices`, { effectiveFrom: today, prices: { R19: 999 }, reason: 'Price later' });
    const preview = await post('owner', `/register/${ids.sale}/preview`, { items: [{ productId: 'R19', qty: 3 }], empties19: 1, cash: 450, depositPart: 0 });
    expect(preview.after.customer.bottles).toBe(2);
    const saved = await patch('owner', `/register/${ids.sale}`, { items: [{ productId: 'R19', qty: 3 }], empties19: 1, cash: 450, depositPart: 0, reason: 'Rider entered 2 instead of 3' });
    expect(saved.ref).toBe(ids.saleRef);
    const t = await tx(ids.saleRef);
    expect(t.id).toBe(ids.sale); expect((t.data as any).items[0]).toMatchObject({ qty: 3, rate: 150 });
    expect((t.data as any).history).toHaveLength(1);
    const row = (await get('owner', '/register')).rows.find((r: any) => r.id === ids.sale);
    expect(row).toMatchObject({ edited: true, updatedBy: 'owner', blocked: null });
    expect(JSON.stringify(await get('owner', `/customers/${ids.ali}/statement`))).toContain('3 × 19L');
    await post('owner', `/customers/${ids.ali}/prices`, { effectiveFrom: today, prices: { R19: 150 }, reason: 'Restore price' });
  });

  it('counter sales, payments, expenses, rentals, refunds and bottle returns can be edited', async () => {
    const sale = await post('rep', '/branch/counter-sales', { customerId: ids.ali, items: [{ productId: 'R19', qty: 2 }], cash: 240 });
    const st = await tx(sale.ref);
    await patch('owner', `/register/${st.id}`, { items: [{ productId: 'R19', qty: 3 }], cash: 360, customerId: ids.ali, reason: 'Counter qty was wrong' });
    expect((await tx(sale.ref)).id).toBe(st.id);
    expect(((await tx(sale.ref)).data as any).items[0].qty).toBe(3);

    const pay = await post('rep', '/branch/payments', { customerId: ids.ali, amount: 100 });
    const pt = await tx(pay.ref);
    await patch('owner', `/register/${pt.id}`, { amount: 150, customerId: ids.ali, reason: 'Cash was 150 not 100' });
    expect((await tx(pay.ref)).amount).toBe(150);

    const exp = await post('rep', '/branch/expenses', { amount: 50, category: 'exp:fuel', note: 'Fuel for van' });
    const et = await tx(exp.ref);
    await patch('owner', `/register/${et.id}`, { amount: 70, category: 'exp:fuel', note: 'Fuel and oil', reason: 'Amount was 70' });
    expect((await tx(exp.ref)).amount).toBe(70);

    const rent = await post('rep', '/branch/rentals', { customerId: ids.ali, qty: 1, cash: 1000 });
    const rt = await tx(rent.ref);
    await patch('owner', `/register/${rt.id}`, { qty: 2, cash: 2000, reason: 'Two bottles rented' });
    expect(((await tx(rent.ref)).data as any).qty).toBe(2);

    const back = await post('rep', '/branch/rental-returns', { customerId: ids.ali, qty: 1 });
    const bt = await tx(back.ref);
    await patch('owner', `/register/${bt.id}`, { qty: 2, reason: 'Two bottles came back' });
    expect(((await tx(back.ref)).data as any).qty).toBe(2);
    const move = await prisma.bottleMove.findFirstOrThrow({ where: { transactionId: bt.id } });
    await post('owner', `/bottle-returns/${move.id}/decide`, { qty: 2 });
    expect((await get('owner', `/register/${bt.id}/edit`)).blocked).toMatch(/approved or rejected/);
    await patch('owner', `/register/${bt.id}`, { qty: 1, reason: 'Too late to change' }, 400);

    const due = (await app.get(BottlesService).summary(ids.ali)).due;
    if (due < 0) {
      const refund = await post('rep', '/branch/refunds', { customerId: ids.ali, amount: Math.min(100, -due) });
      const ft = await tx(refund.ref);
      await patch('owner', `/register/${ft.id}`, { amount: Math.min(50, -due) || 1, reason: 'Gave less cash back' });
    }
  });

  it('handovers, bank entries, no-QR sales, stock, adjustments and journals can be edited', async () => {
    const cashSale = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 1 }], cash: 200 });
    const h = await post('rider', '/handovers', { amount: 200, toUserId: ids.admin });
    await post('admin', `/handovers/${h.id}/accept`);
    const ht = await prisma.transaction.findFirstOrThrow({ where: { type: 'handover' }, orderBy: { createdAt: 'desc' } });
    await patch('owner', `/register/${ht.id}`, { amount: 150, reason: 'Counted 150 not 200' });
    expect((await prisma.handover.findUniqueOrThrow({ where: { id: h.id } })).amount).toBe(150);

    const sh = await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: 2 }] });
    await post('rep', `/handovers/${sh.id}/accept`);
    const sht = await prisma.transaction.findFirstOrThrow({ where: { type: 'stockHandover' }, orderBy: { createdAt: 'desc' } });
    await patch('owner', `/register/${sht.id}`, { items: [{ productId: 'B19', qty: 1 }], reason: 'Only one bottle sent' });

    const bank = await post('owner', '/bank-entries', { account: 'bank', kind: 'receipt', amount: 400, customerId: ids.ali, reference: 'AB1' });
    const btx = await tx(bank.ref);
    await patch('owner', `/register/${btx.id}`, { amount: 350, reference: 'AB2', customerId: ids.ali, reason: 'Bank slip was 350' });
    expect((await tx(bank.ref)).amount).toBe(350);

    const n = await post('rider', '/deliveries', { noqr: { name: 'Walk by' }, items: [{ productId: 'R19', qty: 1 }], cash: 150 });
    await patch('owner', `/register/${n.id}`, { items: [{ productId: 'R19', qty: 2 }], empties19: 0, cash: 150, name: 'Walk by', reason: 'Two bottles not one' });
    expect(((await prisma.transaction.findUniqueOrThrow({ where: { id: n.id } })).data as any).items[0].qty).toBe(2);

    const buy = await post('owner', '/stock/purchases', { items: [{ productId: 'B19', qty: 3, cost: 100 }], paidFrom: 'cash' });
    const buyTx = await tx(buy.ref);
    await patch('owner', `/register/${buyTx.id}`, { items: [{ productId: 'B19', qty: 4, cost: 100 }], paidFrom: 'cash', reason: 'Four bottles bought' });
    expect((await tx(buy.ref)).amount).toBe(400);

    const adj = await post('owner', '/stock/adjustments', { holder: 'MB', productId: 'B19', qty: 1, reason: 'Found one extra' });
    const adjTx = await tx(adj.ref);
    await patch('owner', `/register/${adjTx.id}`, { qty: 2, items: [{ productId: 'B19', qty: 2 }], note: 'Found two extra', reason: 'Count was two' });

    const led = await post('owner', '/ledger/adjust', { holder: 'cash:' + ids.owner, dir: 'in', amount: 25, note: 'Till extra' });
    const ledTx = await tx(led.ref);
    await patch('owner', `/register/${ledTx.id}`, { amount: 30, dir: 'in', note: 'Till extra cash', reason: 'Amount was 30' });
    expect((await tx(led.ref)).amount).toBe(30);

    const j = await post('owner', '/ledger/journal', { postingDate: today, reason: 'Opening tidy', lines: [{ account: 'cash:' + ids.owner, debit: 10 }, { account: 'exp:shortage', credit: 10 }] });
    await patch('owner', `/register/${j.id}`, { note: 'Opening tidy up', lines: [{ account: 'cash:' + ids.owner, debit: 15 }, { account: 'exp:shortage', credit: 15 }], reason: 'Journal was 15' });
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: j.id } })).ref).toBe(j.ref);
    ids.cashSale = cashSale.id;
  });

  it('blocked linked entries stay locked', async () => {
    const extra = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 1 }], empties19: 3, cash: 0 });
    const move = await prisma.bottleMove.findFirstOrThrow({ where: { transactionId: extra.id, kind: 'empties' } });
    await post('owner', `/bottle-returns/${move.id}/decide`, { qty: 2 });
    expect((await get('owner', `/register/${extra.id}/edit`)).blocked).toMatch(/approved or rejected/);
    await patch('owner', `/register/${extra.id}`, { items: [{ productId: 'R19', qty: 1 }], empties19: 2, cash: 0, reason: 'Change decided empties' }, 400);

    const moveBal = await post('owner', '/balance-moves', { customerId: ids.ali, dir: 'dep2water', amount: 10, reason: 'Customer asked' });
    const balTx = await tx(moveBal.ref);
    expect((await get('owner', `/register/${balTx.id}/edit`)).blocked).toMatch(/Balance moves/);

    const n = await post('rider', '/deliveries', { noqr: { name: 'Later' }, items: [{ productId: 'R19', qty: 1 }], cash: 150 });
    await post('admin', `/noqr/${n.id}/allocate`, { customerId: ids.ali });
    expect((await get('owner', `/register/${n.id}/edit`)).blocked).toMatch(/allocated/);
    const alloc = await prisma.transaction.findFirstOrThrow({ where: { type: 'noqrAllocation' }, orderBy: { createdAt: 'desc' } });
    expect((await get('owner', `/register/${alloc.id}/edit`)).blocked).toMatch(/allocated|cannot be edited/);

    const item = await post('owner', '/store/items', { name: 'Pump', pay: 'cash', cashPrice: 500 });
    const order = await post('cust', '/me/store/orders', { itemId: item.id, pay: 'cash' });
    await post('admin', `/store/orders/${order.id}/deliver`);
    const storeTx = await prisma.transaction.findFirstOrThrow({ where: { type: 'storeSale' } });
    expect((await get('owner', `/register/${storeTx.id}/edit`)).blocked).toMatch(/store order/);

    const booking = await prisma.offDayBooking.create({ data: { customerId: ids.ali, forDate: toDbDate(today), qty: 1, unitPrice: 200, amount: 200, status: 'BOOKED' } });
    const off = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 1 }], cash: 0, offDayBookingId: booking.id });
    expect((await get('owner', `/register/${off.id}/edit`)).blocked).toMatch(/off-day/);
  });

  it('a closed day must be reopened first', async () => {
    const sale = await post('rider', '/deliveries', { customerId: ids.ali, cash: 50 });
    await prisma.dayClose.create({ data: { role: 'admin', date: toDbDate(today), counts: {} } });
    expect((await get('owner', `/register/${sale.id}/edit`)).blocked).toMatch(/closed/);
    expect((await patch('owner', `/register/${sale.id}`, { items: [], empties19: 0, cash: 40, reason: 'Cash was 40' }, 400)).message).toMatch(/closed|reopen/i);
    await post('owner', '/day-close/reopen', { role: 'admin', date: today, reason: 'Need to correct cash' });
    await patch('owner', `/register/${sale.id}`, { items: [], empties19: 0, cash: 40, reason: 'Cash was 40' });
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } })).amount).toBe(40);
  });

  it('refuses a change that would leave cash handed over, stock below zero or bottles negative', async () => {
    const sale = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R13', qty: 1 }], cash: 110 });
    const held = await prisma.transactionLine.aggregate({ where: { account: { code: 'cash:' + ids.rider } }, _sum: { debit: true, credit: true } });
    const cash = (held._sum.debit ?? 0) - (held._sum.credit ?? 0);
    expect(cash).toBeGreaterThan(0);
    const h = await post('rider', '/handovers', { amount: cash, toUserId: ids.admin });
    await post('admin', `/handovers/${h.id}/accept`);
    expect((await patch('owner', `/register/${sale.id}`, { items: [{ productId: 'R13', qty: 1 }], empties19: 0, cash: 10, reason: 'Cash was only 10' }, 400)).message).toMatch(/handed|short/i);

    const heldStock = (await get('owner', '/stock')).places.find((p: any) => p.holder === 'MB')?.items.find((i: any) => i.productId === 'B19')?.qty ?? 0;
    if (heldStock > 0) {
      const clear = await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: heldStock }] });
      await post('rep', `/handovers/${clear.id}/accept`);
    }
    const buy = await post('owner', '/stock/purchases', { items: [{ productId: 'B19', qty: 2, cost: 0 }] });
    const send = await post('owner', '/handovers', { kind: 'STOCK', toHolder: 'MC', items: [{ productId: 'B19', qty: 2 }] });
    await post('rep', `/handovers/${send.id}/accept`);
    const buyTx = await tx(buy.ref);
    expect((await patch('owner', `/register/${buyTx.id}`, { items: [{ productId: 'B19', qty: 1, cost: 0 }], paidFrom: 'cash', reason: 'Only one bought' }, 400)).message).toMatch(/stock/i);

    const bottles = app.get(BottlesService);
    const give = await post('rider', '/deliveries', { customerId: ids.ali, items: [{ productId: 'R19', qty: 1 }], cash: 0 });
    const have = (await bottles.summary(ids.ali)).bottles;
    expect(have).toBeGreaterThan(0);
    const back = await post('rep', '/branch/rental-returns', { customerId: ids.ali, qty: have });
    const move = await prisma.bottleMove.findFirstOrThrow({ where: { transactionId: (await tx(back.ref)).id } });
    await post('owner', `/bottle-returns/${move.id}/decide`, { qty: have });
    expect((await bottles.summary(ids.ali)).bottles).toBe(0);
    expect((await patch('owner', `/register/${give.id}`, { items: [{ productId: 'R19', qty: 0 }], empties19: 0, cash: 50, reason: 'No bottles given' }, 400)).message).toMatch(/bottles|negative/i);
  });
});
