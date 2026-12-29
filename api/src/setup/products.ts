import { Db } from '../common/prisma.service';

/** Products the app itself uses. */
export const BUILT_IN = ['R19', 'R13', 'OPEN', 'OFF', 'DEP', 'B19', 'B13', 'CAP'];

/** Ids of products that were sold, moved as stock, handed over or given loyalty points. */
export async function usedProducts(db: Db): Promise<Set<string>> {
  const rows = await db.$queryRaw<{ id: string | null }[]>`
    SELECT DISTINCT i->>'productId' AS id FROM transactions t, jsonb_array_elements(CASE WHEN jsonb_typeof(t.data->'items') = 'array' THEN t.data->'items' ELSE '[]'::jsonb END) i
    UNION SELECT DISTINCT i->>'productId' FROM transactions t, jsonb_array_elements(CASE WHEN jsonb_typeof(t.data->'history') = 'array' THEN t.data->'history' ELSE '[]'::jsonb END) h,
      jsonb_array_elements(CASE WHEN jsonb_typeof(h->'data'->'items') = 'array' THEN h->'data'->'items' ELSE '[]'::jsonb END) i
    UNION SELECT DISTINCT product_id FROM stock_moves
    UNION SELECT DISTINCT i->>'productId' FROM handovers h, jsonb_array_elements(CASE WHEN jsonb_typeof(h.items) = 'array' THEN h.items ELSE '[]'::jsonb END) i
    UNION SELECT DISTINCT k FROM loyalty_rules r, jsonb_object_keys(CASE WHEN jsonb_typeof(r.points) = 'object' THEN r.points ELSE '{}'::jsonb END) k`;
  return new Set(rows.map((r) => r.id).filter((x): x is string => !!x));
}

/** Why a product's kind cannot change, or null when it can. */
export function kindLock(p: { id: string; kind: string }, used: Set<string>): string | null {
  if (BUILT_IN.includes(p.id) || ['DEPOSIT', 'STORE'].includes(p.kind)) return 'Built-in products keep their kind.';
  if (used.has(p.id)) return 'This product has sales, stock or loyalty points, so its kind stays. Switch it off and add a new one to use another kind.';
  return null;
}

/** Shows the current product codes in saved notes such as "4 × R19, 20 × OPEN · cash PKR 700". */
export async function noteCodes(db: Db) {
  const codes = new Map((await db.product.findMany({ select: { id: true, code: true } })).filter((p) => p.id !== p.code).map((p) => [p.id, p.code]));
  return <T extends string | null | undefined>(note: T, type: string): T => {
    if (!note || !codes.size) return note;
    const swap = (s: string) => s.split(', ').map((part) => part.replace(/^(\d+) × ([A-Za-z0-9]+)$/, (all, q, id) => (codes.has(id) ? `${q} × ${codes.get(id)}` : all))).join(', ');
    const parts = note.split(' · ');
    const at = type === 'noqrSale' ? (parts[0] === 'No QR' ? 1 : -1) : ['sale', 'counterSale', 'earn'].includes(type) ? 0 : -1;
    if (at < 0 || parts[at] == null) return note;
    parts[at] = swap(parts[at]);
    return parts.join(' · ') as T;
  };
}
