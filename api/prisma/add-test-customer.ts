// Adds one more customer who can sign in to the customer app (password "demo1234") to a database that already has the demo data.
// Needs the API running:  API_URL=http://localhost:3000 npm run db:test-customer
// Safe to run again: an existing customer with this phone only gets the password reset.
import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const API = process.env.API_URL || 'http://localhost:3000';
const PW = 'demo1234';
const CUSTOMER = { name: 'Sara Ahmed', phone: '03219876543', areaId: 'A', address: 'House 22, Model Colony' };

async function call(token: string | null, path: string, body?: unknown) {
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}

async function main() {
  if (!(await prisma.customer.findFirst({ where: { phone: CUSTOMER.phone } }))) {
    const owner = (await call(null, '/auth/staff/login', { phone: process.env.SEED_OWNER_PHONE || '03000000000', password: PW })).accessToken as string;
    await call(owner, '/customers', CUSTOMER);
  }
  await prisma.customer.updateMany({ where: { phone: CUSTOMER.phone }, data: { passwordHash: await argon2.hash(PW), mustSetPassword: false } });
  console.log(`Customer app: ${CUSTOMER.name} ${CUSTOMER.phone}, password ${PW}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
