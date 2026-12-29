import { Injectable, NotFoundException } from '@nestjs/common';
import { AccountType } from '../generated/prisma/enums';
import { Db, PrismaService } from '../common/prisma.service';

/** Fixed company accounts created by the seed and looked up by code. */
export const SYSTEM_ACCOUNTS: { code: string; name: string; type: AccountType }[] = [
  { code: 'noqr', name: 'No-QR collections waiting to be allocated', type: 'LIABILITY' },
  { code: 'jazz', name: 'JazzCash', type: 'ASSET' },
  { code: 'bank', name: 'Bank', type: 'ASSET' },
  { code: 'equity', name: 'Owner equity', type: 'EQUITY' },
  { code: 'rev:bottles', name: 'Water sales: bottles', type: 'REVENUE' },
  { code: 'rev:open', name: 'Water sales: open water', type: 'REVENUE' },
  { code: 'rev:offday', name: 'Off-day delivery charges', type: 'REVENUE' },
  { code: 'rev:store', name: 'Store sales', type: 'REVENUE' },
  { code: 'rev:goods', name: 'Bottle and cap sales', type: 'REVENUE' },
  { code: 'rev:other', name: 'Other income', type: 'REVENUE' },
  { code: 'exp:fuel', name: 'Fuel', type: 'EXPENSE' },
  { code: 'exp:salaries', name: 'Salaries', type: 'EXPENSE' },
  { code: 'exp:utilities', name: 'Utilities', type: 'EXPENSE' },
  { code: 'exp:repairs', name: 'Repairs and maintenance', type: 'EXPENSE' },
  { code: 'exp:meals', name: 'Staff meals', type: 'EXPENSE' },
  { code: 'exp:filters', name: 'Filters and chemicals', type: 'EXPENSE' },
  { code: 'exp:stock', name: 'Stock purchases', type: 'EXPENSE' },
  { code: 'exp:other', name: 'Other expenses', type: 'EXPENSE' },
  { code: 'exp:shortage', name: 'Cash shortages and excess', type: 'EXPENSE' },
  { code: 'exp:adjust', name: 'Customer account adjustments', type: 'EXPENSE' },
];

@Injectable()
export class AccountsService {
  constructor(private prisma: PrismaService) {}

  async ensureSystemAccounts(db: Db = this.prisma) {
    for (const a of SYSTEM_ACCOUNTS) await db.account.upsert({ where: { code: a.code }, update: {}, create: a });
  }

  /** Cash held by a person (rider, branch rep, admin, owner). */
  ensureCashAccount(user: { id: string; name: string; branchId?: string | null }, db: Db = this.prisma) {
    return db.account.upsert({ where: { code: 'cash:' + user.id }, update: { name: 'Cash with ' + user.name, branchId: user.branchId }, create: { code: 'cash:' + user.id, name: 'Cash with ' + user.name, type: 'ASSET', userId: user.id, branchId: user.branchId ?? null } });
  }

  /** A customer's water account (positive = customer owes) and deposit account (credit = deposit paid, refundable). */
  async ensureCustomerAccount(c: { id: string; name: string; number: string }, db: Db = this.prisma) {
    await db.account.upsert({ where: { code: 'dep:' + c.id }, update: { name: 'Deposit · ' + c.name + ' · ' + c.number }, create: { code: 'dep:' + c.id, name: 'Deposit · ' + c.name + ' · ' + c.number, type: 'LIABILITY', customerId: c.id } });
    return db.account.upsert({ where: { code: 'ar:' + c.id }, update: { name: c.name + ' · ' + c.number }, create: { code: 'ar:' + c.id, name: c.name + ' · ' + c.number, type: 'ASSET', customerId: c.id } });
  }

  async byCode(code: string, db: Db = this.prisma) {
    const a = await db.account.findUnique({ where: { code } });
    if (!a) throw new NotFoundException('Account not found: ' + code);
    return a;
  }
}
