// Unit tests for the combined statement (water bill + deposit in one table). No database needed: npm run test:unit
// Prices in the examples: 19L = 250, off-day extra = 100, deposit = 500 a bottle.
import { buildCombined, LedgerPiece, MovePiece, TxMeta } from './combined-statement';

const DAY = '2026-12-22';
const at = (hhmm: string, day = DAY) => new Date(`${day}T${hhmm}:00+05:00`); // Pakistan time
const tx = (id: string, type: string, time: string, extra: Partial<TxMeta> = {}, day = DAY): TxMeta =>
  ({ id, ref: 'TX-' + id, type, note: null, method: null, createdAt: at(time, day), ...extra });
const water = (t: TxMeta, debit: number, credit: number, day = DAY): LedgerPiece => ({ account: 'water', debit, credit, date: day, tx: t });
const deposit = (t: TxMeta, debit: number, credit: number, day = DAY): LedgerPiece => ({ account: 'deposit', debit, credit, date: day, tx: t });
const move = (t: TxMeta | null, kind: string, bottles: number, needed: number, time = '10:00', day = DAY): MovePiece =>
  ({ moveId: 'm-' + kind + '-' + time, kind, date: day, createdAt: at(time, day), bottlesChange: bottles, depositNeededChange: needed, tx: t });
const zero = { water: 0, deposit: 0, total: 0 };
const pick = (rows: ReturnType<typeof buildCombined>) => rows.map((r) => [r.part, r.water, r.deposit, r.sum]);

describe('combined statement: one rider visit', () => {
  it('1 · delivery, full-for-empty swap, no cash: one charge row', () => {
    const t = tx('1', 'sale', '12:00');
    expect(pick(buildCombined([water(t, 1000, 0)], [], zero))).toEqual([['charge', 1000, null, 1000]]);
  });

  it('2 · delivery, swap, paid in cash: charge row and cash row', () => {
    const t = tx('2', 'sale', '12:00', { method: 'cash' });
    expect(pick(buildCombined([water(t, 1000, 0), water(t, 0, 1000)], [], zero))).toEqual([
      ['charge', 1000, null, 1000],
      ['cash', -1000, null, -1000],
    ]);
  });

  it('3 · bottles left, no cash: the deposit needed goes on the charge row', () => {
    const t = tx('3', 'sale', '12:00');
    const rows = buildCombined([water(t, 1000, 0)], [move(t, 'delivery', 2, 1000)], zero);
    expect(pick(rows)).toEqual([['charge', 1000, 1000, 2000]]);
    expect(rows[0].bottlesChange).toBe(2);
    expect(rows[0].moveKinds).toEqual(['delivery']);
  });

  it('4 · bottles left, cash covers water and deposit: exactly two rows', () => {
    const t = tx('4', 'sale', '12:00', { method: 'cash' });
    const rows = buildCombined([water(t, 1000, 0), water(t, 0, 1000), deposit(t, 0, 1000)], [move(t, 'delivery', 2, 1000)], zero);
    expect(pick(rows)).toEqual([
      ['charge', 1000, 1000, 2000],
      ['cash', -1000, -1000, -2000],
    ]);
    expect(rows[1].bottlesChange).toBeNull(); // bottles are shown on the charge row only
    expect(rows[1].balance).toBe(0);
  });

  it('5 · cash only (2,000: 600 water, 1,000 deposit, 400 advance): one cash row', () => {
    const t = tx('5', 'payment', '12:00', { method: 'cash' });
    expect(pick(buildCombined([water(t, 0, 1000), deposit(t, 0, 1000)], [], zero))).toEqual([['cash', -1000, -1000, -2000]]);
  });

  it('6 · off-day delivery: the extra is part of the water charge', () => {
    const t = tx('6', 'sale', '12:00');
    expect(pick(buildCombined([water(t, 1400, 0)], [], zero))).toEqual([['charge', 1400, null, 1400]]);
  });

  it('7 · empties back, approved: a charge row with only the deposit going down', () => {
    const t = tx('7', 'empties', '12:00');
    const rows = buildCombined([], [move(t, 'empties', -2, -1000)], zero);
    expect(pick(rows)).toEqual([['charge', null, -1000, -1000]]);
    expect(rows[0].bottlesChange).toBe(-2);
  });

  it('8 · no-QR sale allocated to the customer: same rows as a delivery', () => {
    const t = tx('8', 'noqrAllocation', '12:00');
    expect(pick(buildCombined([water(t, 1000, 0), water(t, 0, 1000), deposit(t, 0, 1000)], [move(t, 'delivery', 2, 1000)], zero))).toEqual([
      ['charge', 1000, 1000, 2000],
      ['cash', -1000, -1000, -2000],
    ]);
  });

  it('a move with no deposit change (e.g. a pending return) adds nothing', () => {
    const t = tx('9', 'empties', '12:00');
    expect(buildCombined([], [move(t, 'empties', 0, 0)], zero)).toEqual([]);
  });
});

describe('combined statement: other transactions', () => {
  it('moving money from the deposit to the water bill is one row that nets to 0', () => {
    const t = tx('10', 'balMove', '12:00');
    expect(pick(buildCombined([deposit(t, 500, 0), water(t, 0, 500)], [], zero))).toEqual([['move', -500, 500, 0]]);
  });

  it('moving money from the water bill to the deposit is one row that nets to 0', () => {
    const t = tx('11', 'balMove', '12:00');
    expect(pick(buildCombined([water(t, 500, 0), deposit(t, 0, 500)], [], zero))).toEqual([['move', 500, -500, 0]]);
  });

  it('bottles rented at the branch: deposit needed on the charge row, deposit paid on the cash row', () => {
    const t = tx('12', 'rental', '12:00', { method: 'cash' });
    expect(pick(buildCombined([deposit(t, 0, 1000)], [move(t, 'rental', 2, 1000)], zero))).toEqual([
      ['charge', null, 1000, 1000],
      ['cash', null, -1000, -1000],
    ]);
  });

  it('a deposit refund: a cash row where the deposit owed goes up', () => {
    const t = tx('13', 'refund', '12:00', { method: 'cash' });
    expect(pick(buildCombined([deposit(t, 500, 0)], [], zero))).toEqual([['cash', null, 500, 500]]);
  });

  it('cash given from a water advance: a cash row where the water owed goes up', () => {
    const t = tx('14', 'refund', '12:00', { method: 'cash' });
    expect(pick(buildCombined([water(t, 300, 0)], [], { water: -500, deposit: 0, total: -500 }))).toEqual([['cash', 300, null, 300]]);
  });

  it('bottles at account opening (no transaction): a charge row of their own', () => {
    const rows = buildCombined([], [move(null, 'opening', 1, 500, '09:00')], zero);
    expect(pick(rows)).toEqual([['charge', null, 500, 500]]);
    expect(rows[0].txId).toBeNull();
    expect(rows[0].id).toBe('move:m-opening-09:00:charge');
  });
});

describe('combined statement: order and balances', () => {
  it('orders by date and time: 12 pm delivery, 4 pm bottles, 6 pm payment', () => {
    const a = tx('a', 'sale', '12:00'), b = tx('b', 'rental', '16:00'), c = tx('c', 'payment', '18:00', { method: 'jazz' });
    // given out of order on purpose
    const rows = buildCombined([water(c, 0, 3000), water(a, 1000, 0)], [move(b, 'rental', 2, 1000, '16:00')], zero);
    expect(rows.map((r) => r.ref)).toEqual(['TX-a', 'TX-b', 'TX-c']);
  });

  it('orders by posting date first, then time', () => {
    const late = tx('late', 'sale', '08:00', {}, '2026-12-21'), early = tx('early', 'sale', '20:00', {}, '2026-12-20');
    const rows = buildCombined([water(late, 500, 0, '2026-12-21'), water(early, 500, 0, '2026-12-20')], [], zero);
    expect(rows.map((r) => r.date)).toEqual(['2026-12-20', '2026-12-21']);
  });

  it('keeps a running balance from the opening, ending at opening + all rows', () => {
    const opening = { water: 2500, deposit: 2000, total: 4500 };
    const t1 = tx('1', 'sale', '09:00', { method: 'cash' }), t2 = tx('2', 'payment', '15:00', { method: 'bank' });
    const rows = buildCombined([water(t1, 1000, 0), water(t1, 0, 1000), deposit(t1, 0, 1000), water(t2, 0, 2500)], [move(t1, 'delivery', 2, 1000, '09:00')], opening);
    expect(rows.map((r) => r.balance)).toEqual([6500, 4500, 2000]);
    expect(rows[rows.length - 1].balance).toBe(opening.total + rows.reduce((s, r) => s + r.sum, 0));
  });

  it('carries the reference, type, method and time', () => {
    const t = tx('x', 'sale', '12:00', { method: 'cash', note: '4 × R19' });
    const [row] = buildCombined([water(t, 1000, 0)], [], zero);
    expect(row).toMatchObject({ ref: 'TX-x', type: 'sale', method: 'cash', note: '4 × R19', date: DAY, at: at('12:00').toISOString(), id: 'x:charge' });
  });
});
