// Demo data for trying the system: staff with password "demo1234", customers, deliveries, a pending return,
// a no-QR sale, a handover and an off-day booking. Run against an EMPTY, seeded database with the API running:
//   npm run db:seed && API_URL=http://localhost:3000 npm run db:demo
import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const API = process.env.API_URL || 'http://localhost:3000';
const PW = 'demo1234';

async function call(token: string | null, path: string, body?: unknown) {
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}
const login = async (phone: string) => (await call(null, '/auth/staff/login', { phone, password: PW })).accessToken as string;

async function main() {
  const hash = await argon2.hash(PW);
  const staff = [
    { phone: '03000000000', name: 'Owner', role: 'OWNER', branchId: null },
    { phone: '03001112222', name: 'Hamza', role: 'ADMIN', branchId: 'MC' },
    { phone: '03005556666', name: 'Sana', role: 'ACCOUNTANT', branchId: null },
    { phone: '03007778888', name: 'Usman', role: 'BRANCH_REP', branchId: 'MC' },
    { phone: '03003334444', name: 'Imran', role: 'RIDER', branchId: 'MC' },
    { phone: '03009990000', name: 'Kashif', role: 'RIDER', branchId: 'MC' },
  ] as const;
  const ids: Record<string, string> = {};
  for (const s of staff) {
    const u = await prisma.user.upsert({ where: { phone: s.phone }, update: { passwordHash: hash, mustSetPassword: false }, create: { ...s, passwordHash: hash, mustSetPassword: false } });
    if (s.role !== 'ACCOUNTANT') await prisma.account.upsert({ where: { code: 'cash:' + u.id }, update: {}, create: { code: 'cash:' + u.id, name: 'Cash with ' + u.name, type: 'ASSET', userId: u.id } });
    ids[s.name] = u.id;
  }
  const owner = await login('03000000000');
  const today = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()) + 'T00:00:00Z').getUTCDay();
  // area A delivers today (Imran); area B on two other days (Kashif)
  await fetch(API + '/setup/areas/A', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + owner }, body: JSON.stringify({ riderId: ids.Imran, deliveryDays: [today, (today + 3) % 7].sort() }) });
  await fetch(API + '/setup/areas/B', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + owner }, body: JSON.stringify({ riderId: ids.Kashif, deliveryDays: [(today + 1) % 7, (today + 4) % 7].sort() }) });

  const people = [['Ahmed Chaudhry', '03264906409', 'A', 2], ['Fatima Malik', '03214567890', 'A', 1], ['Bilal Hussain', '03331234567', 'A', 3], ['Ayesha Siddiqui', '03451239876', 'A', 0], ['Usman Tariq', '03007654321', 'B', 2], ['Zainab Ali', '03129876543', 'B', 1]] as const;
  const cust: string[] = [];
  for (const [name, phone, area, bottles] of people) {
    const c = await call(owner, '/customers', { name, phone, areaId: area, address: 'House ' + (10 + cust.length) + ', Model Colony' });
    if (bottles) await prisma.bottleMove.create({ data: { customerId: c.id, postingDate: new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()) + 'T00:00:00Z'), kind: 'opening', qty: bottles, note: bottles + ' × 19L with the customer when the account opened' } });
    cust.push(c.id);
  }
  await history(owner, ids, cust);

  // a second customer who can sign in to the customer app (added after the history so the report data stays the same)
  const sara = await call(owner, '/customers', { name: 'Sara Ahmed', phone: '03219876543', areaId: 'A', address: 'House 22, Model Colony' });
  await prisma.bottleMove.create({ data: { customerId: sara.id, postingDate: new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()) + 'T00:00:00Z'), kind: 'opening', qty: 1, note: '1 × 19L with the customer when the account opened' } });

  // two app sign-ups waiting for approval
  await call(null, '/auth/customer/signup', { name: 'Hina Raza', phone: '03011112233', address: 'Street 4, Gulberg' });
  await call(null, '/auth/customer/signup', { name: 'Omar Farooq', phone: '03022223344', address: 'Block C, Model Colony' });

  const imran = await login('03003334444');
  await call(imran, '/deliveries', { customerId: cust[0], items: [{ productId: 'R19', qty: 2 }], empties19: 2, cash: 300 });
  await call(imran, '/deliveries', { customerId: cust[1], items: [{ productId: 'R19', qty: 2 }], empties19: 1, cash: 1300 });
  await call(imran, '/deliveries', { customerId: cust[2], empties19: 4 }); // more empties than filled → approval
  await call(imran, '/deliveries', { items: [{ productId: 'R19', qty: 1 }], cash: 150, noqr: { name: 'Gate 5 guard' } });
  await call(imran, '/handovers', { toUserId: ids.Hamza, amount: 1000, note: 'Morning collection' });

  const usman = await login('03007778888');
  await call(usman, '/branch/counter-sales', { items: [{ productId: 'R19', qty: 3 }], cash: 360 });
  await call(usman, '/branch/counter-sales', { customerId: cust[4], items: [{ productId: 'OPEN', qty: 20 }], cash: 0 });

  const sana = await login('03005556666');
  await call(sana, '/bank-entries', { account: 'jazz', kind: 'receipt', amount: 500, customerId: cust[3], reference: 'TID 88123' });
  // customer app: store items, banners, and a customer who can sign in
  await call(owner, '/store/items', { name: '19L bottle stand', description: 'Steel stand for one bottle', pay: 'both', cashPrice: 1200, points: 20, sortOrder: 1 });
  await call(owner, '/store/items', { name: 'Water dispenser (hot and cold)', pay: 'cash', cashPrice: 18500, sortOrder: 2 });
  await call(owner, '/store/items', { name: 'Free 19L refill', pay: 'points', points: 10, sortOrder: 3 });
  const pk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const inTwoWeeks = new Date(Date.parse(pk + 'T00:00:00Z') + 14 * 864e5).toISOString().slice(0, 10);
  await call(owner, '/banners', { title: 'Free 19L on your 10th bottle', message: 'Collect points on every bottle and swap them in the Store.', type: 'offer', button: 'store', startDate: pk, endDate: inTwoWeeks, sortOrder: 1 });
  await call(owner, '/banners', { title: 'New prices from 1 January', message: '19L delivery becomes PKR 160. Your current price stays until then.', type: 'price', button: 'prices', startDate: pk, endDate: inTwoWeeks, sortOrder: 2 });
  await prisma.customer.updateMany({ where: { phone: { in: ['03214567890', '03219876543'] } }, data: { passwordHash: hash, mustSetPassword: false } });
  console.log('Customer app: Fatima Malik 03214567890 and Sara Ahmed 03219876543, password ' + PW);
  console.log('Demo ready. Staff sign in with password "' + PW + '":');
  for (const s of staff) console.log(`  ${s.role.padEnd(10)} ${s.name.padEnd(8)} ${s.phone}`);
}
/**
 * About four months of past activity so the reports have something to show: each customer buys at their own pace
 * (one heavy, one stops buying → Lost, one slows down → Slipping), walk-in counter sales, weekly cash handovers to the owner,
 * monthly salaries and utilities, weekly fuel, and weekly meter readings. Entries are made through the API, then moved to their day.
 */
async function history(owner: string, ids: Record<string, string>, cust: string[]) {
  const DAYS = 120;
  const pkToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const dayOf = (n: number) => new Date(Date.parse(pkToday + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  const imran = await login('03003334444'), kashif = await login('03009990000'), usman = await login('03007778888');
  // map pins around Model Colony (the last customer has none yet: the rider's app saves it at the next delivery)
  const pins = [[24.8962, 67.1921], [24.8981, 67.1958], [24.8934, 67.1887], [24.8999, 67.1903], [24.8915, 67.1979]];
  for (const [i, [lat, lng]] of pins.entries()) await prisma.customer.update({ where: { id: cust[i] }, data: { pinLat: lat, pinLng: lng, pinSource: 'rider' } });
  // prices and the points rate start before the history
  const start = new Date(dayOf(DAYS + 10) + 'T00:00:00Z');
  await prisma.areaPrice.updateMany({ data: { effectiveFrom: start } });
  await prisma.branchPrice.updateMany({ data: { effectiveFrom: start } });
  await prisma.customerPrice.updateMany({ data: { effectiveFrom: start } });
  await prisma.loyaltyRule.updateMany({ data: { effectiveFrom: start } });
  // customers opened before the history starts; opening bottles moved to that day
  for (const [i, id] of cust.entries()) {
    const opened = dayOf(DAYS + 5 - i * 3);
    await prisma.customer.update({ where: { id }, data: { createdAt: new Date(opened + 'T09:00:00+05:00') } });
    await prisma.bottleMove.updateMany({ where: { customerId: id, kind: 'opening' }, data: { postingDate: new Date(opened + 'T00:00:00Z') } });
  }
  // [customer index, rider token, every n days, bottles, stops buying n days ago (0 = still buying), slows down in the last 30 days]
  const plan: [number, string, number, number, number, boolean][] = [[0, imran, 2, 3, 0, false], [1, imran, 7, 2, 0, false], [2, imran, 4, 2, 70, false], [3, imran, 12, 1, 0, false], [4, kashif, 4, 2, 0, true], [5, kashif, 6, 2, 0, false]];
  let meter = 250_000, soldMc = 0;
  for (let n = DAYS; n >= 1; n--) {
    const date = dayOf(n);
    const marker = new Date();
    await new Promise((r) => setTimeout(r, 5));
    if (n === DAYS) await call(owner, '/ledger/journal', { postingDate: pkToday, reason: 'Owner capital to start the business', lines: [{ account: 'cash:' + ids.Owner, debit: 100000 }, { account: 'equity', credit: 100000 }] });
    for (const [ci, tok, every, qty, stop, slows] of plan) {
      if ((n + ci) % every !== 0 || (stop && n <= stop) || (slows && n <= 30 && n % 12 !== 0)) continue;
      await call(tok, '/deliveries', { customerId: cust[ci], items: [{ productId: 'R19', qty }], empties19: qty, cash: qty * 150 });
      soldMc += qty * 19;
    }
    { const q = 3 + (n % 4); await call(usman, '/branch/counter-sales', { items: [{ productId: 'R19', qty: q }, { productId: 'OPEN', qty: 20 }], cash: q * 120 + 100 }); soldMc += q * 19 + 20; }
    if (n % 7 === 0) {
      await call(owner, '/expenses', { amount: 1000, category: 'exp:fuel', note: 'Bikes fuel for the week' });
      for (const [tok, who] of [[imran, 'Imran'], [kashif, 'Kashif'], [usman, 'Usman']] as const) {
        const acc = await prisma.account.findUnique({ where: { code: 'cash:' + ids[who] } });
        const agg = await prisma.transactionLine.aggregate({ where: { accountId: acc!.id }, _sum: { debit: true, credit: true } });
        const cash = (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
        if (cash > 0) { const h = await call(tok, '/handovers', { toUserId: ids.Owner, amount: cash, note: 'Weekly cash' }); await call(owner, `/handovers/${h.id}/accept`, {}); }
      }
      const loss = n === 28 ? 1.06 : 1.012; // one week with a big difference to show the flag
      meter += Math.round(soldMc * loss) + (n % 3); soldMc = 0;
      await call(owner, '/reports/meter', { branchId: 'MC', date, reading: meter });
    }
    if (date.endsWith('-01')) {
      await call(owner, '/expenses', { amount: 12000, category: 'exp:salaries', note: 'Salaries' });
      await call(owner, '/expenses', { amount: 4000, category: 'exp:utilities', note: 'Electricity and water' });
    }
    if (n === 45) await call(owner, '/expenses', { amount: 12000, category: 'exp:repairs', note: 'RO plant membrane' });
    // move everything made in this loop to its day
    const d = new Date(date + 'T00:00:00Z');
    const at = new Date(date + 'T11:00:00+05:00');
    const txs = await prisma.transaction.findMany({ where: { createdAt: { gt: marker } }, select: { id: true } });
    const tid = txs.map((t) => t.id);
    if (tid.length) {
      await prisma.transaction.updateMany({ where: { id: { in: tid } }, data: { postingDate: d, createdAt: at } });
      await prisma.transactionLine.updateMany({ where: { transactionId: { in: tid } }, data: { postingDate: d } }); // lines take the entry's date (trigger)
      await prisma.bottleMove.updateMany({ where: { transactionId: { in: tid } }, data: { postingDate: d } });
      await prisma.pointsEntry.updateMany({ where: { txId: { in: tid } }, data: { date: d, expiresOn: new Date(Date.parse(date + 'T00:00:00Z') + 365 * 864e5) } });
      await prisma.notification.updateMany({ where: { createdAt: { gt: marker } }, data: { createdAt: at, pushedAt: at } });
    }
    await prisma.handover.updateMany({ where: { createdAt: { gt: marker } }, data: { createdAt: at } }).catch(() => undefined);
  }
  // every past day closed by everyone, so month-end shows finished months
  const roles = ['owner', 'admin', 'accountant', 'rep:' + ids.Usman];
  for (let n = DAYS; n >= 1; n--) await prisma.dayClose.createMany({ data: roles.map((role) => ({ role, date: new Date(dayOf(n) + 'T00:00:00Z'), closedAt: new Date(dayOf(n) + 'T21:00:00+05:00'), counts: {} })) });
  console.log('History: ' + DAYS + ' days of past entries added.');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
