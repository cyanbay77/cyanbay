import { Db } from './prisma.service';

/** Makes entries that spend the same cash or stock wait for each other until the current database transaction ends. */
export async function lockFor(db: Db, ...keys: string[]) {
  for (const k of [...new Set(keys)].sort()) await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${k}))`;
}

export const money = (n: number) => 'PKR ' + new Intl.NumberFormat('en-US').format(n);
export const litresText = (n: number) => new Intl.NumberFormat('en-US').format(n) + ' L';
