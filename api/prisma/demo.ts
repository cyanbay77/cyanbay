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
  await prisma.customer.updateMany({ where: { phone: '03214567890' }, data: { passwordHash: hash, mustSetPassword: false } });
  console.log('Customer app: Fatima Malik 03214567890, password ' + PW);
  console.log('Demo ready. Staff sign in with password "' + PW + '":');
  for (const s of staff) console.log(`  ${s.role.padEnd(10)} ${s.name.padEnd(8)} ${s.phone}`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
