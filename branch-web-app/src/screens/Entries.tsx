import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { describe, Entry, typeLabel, useCategories } from '../data';
import { fmt, money, signed, time12, todayPk } from '../format';
import { LoadErr } from '../ui';
import { formOf } from './TxForm';

export function EditButton({ e }: { e: Entry }) {
  const nav = useNavigate();
  return e.edit ? <button className="edit" onClick={() => nav('/edit', { state: { entry: e, form: formOf(e) } })}>Edit</button> : null;
}
const stockQty = (note: string | null) => [...(note ?? '').matchAll(/(\d+) ×/g)].reduce((s, m) => s + Number(m[1]), 0);

export default function Entries() {
  const { data: d, error } = useQuery({ queryKey: ['branch', 'entries', todayPk()], queryFn: () => api<{ opening: number; salesToday: number; count: number; rows: Entry[] }>('/branch/entries') });
  const cats = useCategories().data;
  if (!d) return error ? <LoadErr error={error} /> : <span className="s13">Loading…</span>;
  return (
    <>
      <span className="s13">Sales today PKR {fmt(d.salesToday)} · {d.count} entries · cash at start of day PKR {money(d.opening)}</span>
      {d.rows.map((e) => (
        <article className="row p12" key={e.id}>
          <div className="col2">
            <span className="t13b">{describe(e, cats?.find((c) => c.code === e.edit?.category)?.name)}</span>
            {e.other && <span className="other">{e.other}</span>}
            <span className="s11">{time12(e.createdAt)} · {e.ref} · {typeLabel(e.type)}</span>
          </div>
          <div className="col2 end">
            <span className="t14b nowrap">{e.type.startsWith('stock') ? 'Qty ' + stockQty(e.note) : 'PKR ' + fmt(e.amount)}</span>
            <span className="s11" style={{ color: e.move > 0 ? '#1C7A3E' : e.move < 0 ? '#B42318' : undefined }}>Cash {signed(e.move)}</span>
            <span className="s11">Cash after {money(e.balance)}</span>
            <EditButton e={e} />
          </div>
        </article>
      ))}
      {!d.rows.length && <div className="s13">Nothing recorded today yet.</div>}
    </>
  );
}
