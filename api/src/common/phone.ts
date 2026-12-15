import { BadRequestException } from '@nestjs/common';

/** Pakistani mobile numbers are stored as 03XXXXXXXXX (11 digits). Accepts +92 / 92 / 0 forms. */
export function normalizePhone(raw: string): string {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2);
  if (d.length === 10 && d.startsWith('3')) d = '0' + d;
  if (!/^03\d{9}$/.test(d)) throw new BadRequestException('Enter a valid Pakistani mobile number, e.g. 03001234567.');
  return d;
}
