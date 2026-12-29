// Starting data: company accounts, branches, service areas, products, prices and the first owner.
// Safe to run again: existing rows are kept.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { SYSTEM_ACCOUNTS } from '../src/ledger/accounts.service';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const d = (s: string) => new Date(s + 'T00:00:00.000Z');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

async function main() {
  for (const a of SYSTEM_ACCOUNTS) await prisma.account.upsert({ where: { code: a.code }, update: {}, create: a });

  await prisma.branch.upsert({ where: { id: 'MB' }, update: {}, create: { id: 'MB', name: 'Master branch', isMaster: true, hasMeter: true, openedOn: d(today) } });
  await prisma.branch.upsert({ where: { id: 'MC' }, update: {}, create: { id: 'MC', name: 'Model Colony', hasMeter: true, openedOn: d(today) } });
  for (const b of ['MB', 'MC']) await prisma.account.upsert({ where: { code: 'branch-cash:' + b }, update: {}, create: { code: 'branch-cash:' + b, name: 'Branch cash · ' + b, type: 'ASSET', branchId: b } });

  const products = [
    { id: 'R19', code: '19L', name: '19L refill', kind: 'BOTTLE' as const, litres: 19, revenueAccountCode: 'rev:bottles', trackStock: true, sortOrder: 1 },
    { id: 'R13', code: '13L', name: '13L refill', kind: 'BOTTLE' as const, litres: 13, revenueAccountCode: 'rev:bottles', trackStock: true, sortOrder: 2 },
    { id: 'OPEN', name: 'Open water (per litre)', kind: 'OPEN_WATER' as const, litres: 1, revenueAccountCode: 'rev:open', sortOrder: 3 },
    { id: 'OFF', name: 'Off-day delivery charge (per bottle)', kind: 'SERVICE' as const, revenueAccountCode: 'rev:offday', sortOrder: 4 },
    { id: 'DEP', name: '19L bottle deposit (refundable, per bottle)', kind: 'DEPOSIT' as const, sortOrder: 5 },
    { id: 'B19', name: '19L bottle', kind: 'GOODS' as const, revenueAccountCode: 'rev:goods', trackStock: true, countAtClose: true, sortOrder: 6 },
    { id: 'B13', name: '13L bottle', kind: 'GOODS' as const, revenueAccountCode: 'rev:goods', trackStock: true, countAtClose: true, sortOrder: 7 },
    { id: 'CAP', name: 'Bottle cap', kind: 'GOODS' as const, revenueAccountCode: 'rev:goods', sortOrder: 8 },
  ];
  for (const p of products) await prisma.product.upsert({ where: { id: p.id }, update: {}, create: { code: p.id, ...p } });

  for (const a of [{ id: 'A', name: 'Model Colony North', days: [1, 4] }, { id: 'B', name: 'Model Colony South', days: [2, 5] }]) {
    await prisma.serviceArea.upsert({ where: { id: a.id }, update: {}, create: { id: a.id, name: a.name, branchId: 'MC', deliveryDays: a.days } });
    for (const [productId, price] of Object.entries({ R19: 150, R13: 110, OPEN: 6, OFF: 50, DEP: 1000, B19: 1200, B13: 900, CAP: 10 })) {
      await prisma.areaPrice.upsert({ where: { areaId_productId_effectiveFrom: { areaId: a.id, productId, effectiveFrom: d(today) } }, update: {}, create: { areaId: a.id, productId, price, effectiveFrom: d(today) } });
    }
  }
  for (const [productId, price] of Object.entries({ R19: 120, R13: 90, OPEN: 5 })) {
    await prisma.branchPrice.upsert({ where: { branchId_productId_effectiveFrom: { branchId: 'MC', productId, effectiveFrom: d(today) } }, update: {}, create: { branchId: 'MC', productId, price, effectiveFrom: d(today) } });
  }

  // loyalty: 1 point per 19L bottle (the owner can change it)
  await prisma.loyaltyRule.upsert({ where: { effectiveFrom: d(today) }, update: {}, create: { effectiveFrom: d(today), per19: 1 } });

  const phone = process.env.SEED_OWNER_PHONE || '03000000000';
  const owner = await prisma.user.upsert({ where: { phone }, update: {}, create: { name: process.env.SEED_OWNER_NAME || 'Owner', phone, role: 'OWNER', mustSetPassword: true } });
  await prisma.account.upsert({ where: { code: 'cash:' + owner.id }, update: {}, create: { code: 'cash:' + owner.id, name: 'Cash with ' + owner.name, type: 'ASSET', userId: owner.id } });
  console.log(`Seed done. Owner ${owner.name} (${owner.phone}): sign in with "first sign-in" to get an SMS code and set the password.`);
}

main().finally(() => prisma.$disconnect());
