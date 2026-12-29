import { BadRequestException } from '@nestjs/common';
import { Db } from './prisma.service';
import { lockFor } from './lock';

/** Codes the app itself uses for other things: ADM holds the admin's stock, COUNTER stands for walk-in sales in reports. */
export const RESERVED: Record<string, string[]> = { areas: ['COUNTER'], branches: ['ADM'] };

const KINDS: Record<string, { prefix: string; taken: (db: Db, code: string) => Promise<unknown> }> = {
  areas: { prefix: 'SA', taken: (db, id) => db.serviceArea.findUnique({ where: { id } }) },
  branches: { prefix: 'BR', taken: (db, id) => db.branch.findUnique({ where: { id } }) },
  products: { prefix: 'PR', taken: (db, code) => db.product.findFirst({ where: { OR: [{ id: code }, { code }] } }) },
  store: { prefix: 'SI', taken: (db, code) => db.storeItem.findUnique({ where: { code } }) },
};

async function find(db: Db, key: string) {
  const k = Object.prototype.hasOwnProperty.call(KINDS, key) ? KINDS[key] : null;
  if (!k) throw new BadRequestException('Unknown kind of code.');
  let n = (await db.codeCounter.findUnique({ where: { key } }))?.last ?? 0;
  for (;;) {
    const code = k.prefix + String(++n).padStart(3, '0');
    if (!(await k.taken(db, code))) return { code, n };
  }
}

/** The code the next record would get. Nothing is used up. */
export async function previewCode(db: Db, key: string) { return (await find(db, key)).code; }

/** Takes the next free code. Call inside a transaction: others asking for the same kind wait until it ends. */
export async function nextCode(db: Db, key: string) {
  await lockFor(db, 'code:' + key);
  const { code, n } = await find(db, key);
  await db.codeCounter.upsert({ where: { key }, update: { last: n }, create: { key, last: n } });
  return code;
}

/** The typed code, or a generated one when none was typed. */
export async function codeFor(db: Db, key: string, typed?: string | null) {
  if (!typed) return nextCode(db, key);
  if (RESERVED[key]?.includes(typed)) throw new BadRequestException(`The code ${typed} is used by the app itself. Pick another one.`);
  return typed;
}
