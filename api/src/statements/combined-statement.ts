/**
 * Combined statement: the customer's water bill and deposit in one table.
 *
 * One transaction (a rider visit, a payment, a branch sale, …) can touch both sides at once: a delivery charges the
 * water bill and, when bottles are left, raises the deposit needed; the cash received pays the water bill first and
 * then the deposit. Here the pieces of each transaction are grouped into at most two rows:
 *
 *   charge: the water bill charge (debit on ar:) and the deposit change from bottles left or returned (bottle moves);
 *   cash:   the water bill payment (credit on ar:) and the part of it paid to or refunded from the deposit (dep: lines).
 *
 * A move between the water bill and the deposit (type balMove) stays one row ("move"), which nets to 0.
 * Bottle moves with no transaction (opening bottles, adjustments) are a charge row of their own.
 *
 * Signs: every amount is how much the row adds to what the customer owes. Positive = owes more, negative = owes less.
 * This is a pure function so it can be tested without a database.
 */

export interface TxMeta {
  id: string;
  ref: string;
  type: string;
  note: string | null;
  method: string | null;
  createdAt: Date;
}

/** A line on the customer's water (ar:) or deposit (dep:) account. */
export interface LedgerPiece {
  account: 'water' | 'deposit';
  debit: number;
  credit: number;
  date: string; // posting date, YYYY-MM-DD
  tx: TxMeta;
}

/** A bottle move that changed the deposit needed. */
export interface MovePiece {
  moveId: string;
  kind: string; // opening | delivery | empties | rental | return | adjust
  date: string; // posting date, YYYY-MM-DD
  createdAt: Date;
  bottlesChange: number;
  depositNeededChange: number;
  tx: TxMeta | null;
}

export interface Totals {
  water: number;
  deposit: number;
  total: number;
}

export interface CombinedRow {
  id: string; // "<txId>:charge", "<txId>:cash", "<txId>:move" or "move:<moveId>:charge"
  part: 'charge' | 'cash' | 'move';
  txId: string | null;
  ref: string | null;
  type: string | null; // transaction type (sale, payment, counterSale, rental, balMove, …); null for a move with no transaction
  method: string | null; // cash | jazz | bank
  note: string | null;
  date: string; // posting date
  at: string; // when it was recorded (ISO timestamp)
  water: number | null; // null: the row doesn't touch the water bill
  deposit: number | null; // null: the row doesn't touch the deposit
  sum: number;
  balance: number; // water bill + deposit owed after this row
  bottlesChange: number | null; // bottles left (+) or returned (−) in this row, if any
  moveKinds: string[]; // kinds of the bottle moves in this row
}

interface Group {
  order: number;
  key: string;
  tx: TxMeta | null;
  date: string;
  at: Date;
  move: boolean;
  chargeWater: number | null;
  cashWater: number | null;
  cashDeposit: number | null;
  moveDeposit: number | null;
  bottles: number;
  moveKinds: string[];
}

const add = (a: number | null, b: number) => (a ?? 0) + b;

export function buildCombined(ledger: LedgerPiece[], moves: MovePiece[], opening: Totals): CombinedRow[] {
  const groups = new Map<string, Group>();
  const group = (key: string, tx: TxMeta | null, date: string, at: Date): Group => {
    let g = groups.get(key);
    if (!g) {
      g = { order: groups.size, key, tx, date, at, move: false, chargeWater: null, cashWater: null, cashDeposit: null, moveDeposit: null, bottles: 0, moveKinds: [] };
      groups.set(key, g);
    }
    if (!g.tx && tx) g.tx = tx;
    // earliest posting date and time of the pieces
    if (date < g.date || (date === g.date && at < g.at)) {
      g.date = date;
      g.at = at;
    }
    return g;
  };

  for (const l of ledger) {
    const g = group(l.tx.id, l.tx, l.date, l.tx.createdAt);
    if (l.tx.type === 'balMove') g.move = true;
    const owed = l.debit - l.credit; // on both accounts, debit = customer owes more (dep: is what Cyan Bay holds)
    if (l.account === 'deposit') g.cashDeposit = add(g.cashDeposit, owed);
    else if (l.tx.type === 'refund') g.cashWater = add(g.cashWater, owed); // cash given from a water advance: owed goes up
    else if (owed > 0) g.chargeWater = add(g.chargeWater, owed);
    else if (owed < 0) g.cashWater = add(g.cashWater, owed);
  }
  for (const m of moves) {
    if (!m.depositNeededChange) continue;
    const g = m.tx ? group(m.tx.id, m.tx, m.date, m.tx.createdAt) : group('move:' + m.moveId, null, m.date, m.createdAt);
    g.moveDeposit = add(g.moveDeposit, m.depositNeededChange);
    g.bottles += m.bottlesChange;
    if (!g.moveKinds.includes(m.kind)) g.moveKinds.push(m.kind);
  }

  const sorted = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || a.at.getTime() - b.at.getTime() || a.order - b.order);

  const rows: CombinedRow[] = [];
  let balance = opening.total;
  const push = (g: Group, part: CombinedRow['part'], water: number | null, deposit: number | null, withBottles: boolean) => {
    const sum = (water ?? 0) + (deposit ?? 0);
    balance += sum;
    rows.push({
      id: (g.tx ? g.tx.id : g.key) + ':' + part,
      part,
      txId: g.tx?.id ?? null,
      ref: g.tx?.ref ?? null,
      type: g.tx?.type ?? null,
      method: g.tx?.method ?? null,
      note: g.tx?.note ?? null,
      date: g.date,
      at: g.at.toISOString(),
      water,
      deposit,
      sum,
      balance,
      bottlesChange: withBottles && g.moveKinds.length ? g.bottles : null,
      moveKinds: withBottles ? g.moveKinds : [],
    });
  };

  for (const g of sorted) {
    if (g.move) {
      // water and deposit sides of the move, plus anything else in it (there shouldn't be)
      const water = (g.chargeWater ?? 0) + (g.cashWater ?? 0);
      const deposit = (g.cashDeposit ?? 0) + (g.moveDeposit ?? 0);
      push(g, 'move', water, deposit, true);
      continue;
    }
    if (g.chargeWater != null || g.moveDeposit != null) push(g, 'charge', g.chargeWater, g.moveDeposit, true);
    if (g.cashWater != null || g.cashDeposit != null) push(g, 'cash', g.cashWater, g.cashDeposit, false);
  }
  return rows;
}
