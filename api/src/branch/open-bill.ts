import { BadRequestException } from '@nestjs/common';

/** Open-litre refills may be charged PKR 10 more or less than qty × rate. */
export const OPEN_SLACK = 10;

export function chargedOf(listBill: number, openQty: number, asked?: number | null) {
  if (asked == null) return listBill;
  if (!Number.isInteger(asked) || asked < 0) throw new BadRequestException('The refill amount must be a whole number, 0 or more.');
  if (!openQty) {
    if (asked !== listBill) throw new BadRequestException('The refill amount can change by PKR 10 only when open litres are sold.');
    return listBill;
  }
  const min = Math.max(1, listBill - OPEN_SLACK), max = listBill + OPEN_SLACK;
  if (asked < min || asked > max) throw new BadRequestException(`The refill amount can be PKR ${min} to PKR ${max}.`);
  return asked;
}

const fits = (listBill: number, openQty: number, bill: number) => {
  if (!Number.isInteger(bill) || bill < 1) return false;
  if (!openQty) return bill === listBill;
  return bill >= Math.max(1, listBill - OPEN_SLACK) && bill <= listBill + OPEN_SLACK;
};

/** Use the asked amount, or keep a stored charge when it still fits the new calculated bill. */
export function resolveBill(listBill: number, openQty: number, asked?: number | null, fallback?: number | null) {
  if (asked != null) return chargedOf(listBill, openQty, asked);
  if (fallback != null && fits(listBill, openQty, fallback)) return fallback;
  return listBill;
}

/** Put a ±10 difference on open-water revenue first, then on the other sale credits. */
export function applyAdjust(revenue: Record<string, number>, adjust: number, openAcc: string) {
  if (!adjust) return;
  if (adjust > 0) {
    revenue[openAcc] = (revenue[openAcc] ?? 0) + adjust;
    return;
  }
  let left = -adjust;
  const take = (acc: string) => {
    const have = revenue[acc] ?? 0, n = Math.min(have, left);
    if (!n) return;
    if (have === n) delete revenue[acc]; else revenue[acc] = have - n;
    left -= n;
  };
  take(openAcc);
  for (const acc of Object.keys(revenue)) if (left) take(acc);
  if (left) throw new BadRequestException('The refill amount is too small for this sale.');
}
