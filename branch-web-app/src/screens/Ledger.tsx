import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { describe, Entry } from '../data';
import { useAuth } from '../auth';
import { addDays, dateLabel, fmt, money, time12, todayPk } from '../format';
import { Choice, LoadErr } from '../ui';
import { EditButton } from './Entries';

interface CashLedger { from: string; to: string; opening: number; closing: number; rows: Entry[] }
interface StockLedger {
  from: string; to: string; products: { id: string; name: string }[]; opening: Record<string, number>; closing: Record<string, number>;
  rows: { ref: string; type: string; note: string | null; other: string; date: string; createdAt: string; change: Record<string, number>; balance: Record<string, number>; locked?: boolean }[];
}

export default function Ledger() {
  const today = todayPk(), min = addDays(today, -90);
  const [tab, setTab] = useState<'cash' | 'inv'>('cash');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const bad = !!from && !!to && from > to;
  const q = { query: { from, to } }, on = !!from && !!to && !bad;
  const cash = useQuery({ queryKey: ['branch', 'ledger', from, to], queryFn: () => api<CashLedger>('/branch/ledger', q), enabled: on && tab === 'cash' });
  const inv = useQuery({ queryKey: ['branch', 'stock-ledger', from, to], queryFn: () => api<StockLedger>('/branch/stock-ledger', q), enabled: on && tab === 'inv' });
  const cur = tab === 'cash' ? cash : inv;
  return (
    <>
      <Choice kind="tab" options={[['cash', 'Cash ledger'], ['inv', 'Inventory ledger']]} value={tab} onPick={setTab} />
      <div className="two">
        <label className="field g4">From<input type="date" className="in h44 p10" value={from} min={min} max={today} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field g4">To<input type="date" className="in h44 p10" value={to} min={min} max={today} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <span className="s11">Up to 90 days back. Grey entries are locked (day closed); white ones are still open.</span>
      {bad && <div role="alert" className="err">The start date is after the end date.</div>}
      <LoadErr error={cur.error} />
      {on && cur.isLoading && <span className="s13">Loading…</span>}
      {on && tab === 'cash' && cash.data && <CashView d={cash.data} />}
      {on && tab === 'inv' && inv.data && <StockView d={inv.data} />}
    </>
  );
}

function CashView({ d }: { d: CashLedger }) {
  return (
    <>
      <span className="s12">Your cash · {dateLabel(d.from)} to {dateLabel(d.to)}, oldest first.</span>
      <div className="open line"><span>Opening balance · {dateLabel(d.from)}</span><span>PKR {money(d.opening)}</span></div>
      {d.rows.map((r) => (
        <article className={'row' + (r.locked ? ' lock' : '')} key={r.id}>
          <div className="col2"><span className="t13b">{describe(r)}</span>{r.other && <span className="other">{r.other}</span>}<span className="s11">{dateLabel(r.date)} {time12(r.createdAt)} · {r.ref}</span></div>
          <div className="col2 end">
            <span className="t13b nowrap" style={{ color: r.move >= 0 ? '#1C7A3E' : '#B42318' }}>{r.move >= 0 ? '+' : '−'} {fmt(Math.abs(r.move))}</span>
            <span className="s11 nowrap">Balance {money(r.balance)}</span>
            <span className={'lock-txt' + (r.locked ? ' on' : '')}>{r.locked ? 'Locked' : 'Open'}</span>
            <EditButton e={r} />
          </div>
        </article>
      ))}
      <div className="close line"><span>Closing balance · {dateLabel(d.to)}</span><span>PKR {money(d.closing)}</span></div>
    </>
  );
}

function StockView({ d }: { d: StockLedger }) {
  const { me } = useAuth();
  const [prod, setProd] = useState(d.products[0]?.id ?? '');
  const p = d.products.find((x) => x.id === prod);
  if (!p) return <div className="s13">No stock is kept at this branch.</div>;
  const rows = d.rows.filter((r) => r.change[prod]);
  return (
    <>
      <Choice kind="prod" options={d.products.map((x) => [x.id, x.name.replace(/ bottle$/, '')])} value={prod} onPick={setProd} />
      <span className="s12">{p.name} stock at {me!.branch?.name} · {dateLabel(d.from)} to {dateLabel(d.to)}, oldest first.</span>
      <div className="open"><strong>Opening · {dateLabel(d.from)}</strong><span>{d.opening[prod] ?? 0} bottles</span></div>
      {rows.map((r) => {
        const n = r.change[prod];
        return (
          <article className={'row' + (r.locked ? ' lock' : '')} key={r.ref}>
            <div className="col2"><span className="t13b">{describe(r)}</span>{r.other && <span className="other">{r.other}</span>}<span className="s11">{dateLabel(r.date)} {time12(r.createdAt)} · {r.ref}</span></div>
            <div className="col2 end noshrink"><span className="t14bb" style={{ color: n >= 0 ? '#1C7A3E' : '#B42318' }}>{n > 0 ? '+' : '−'}{Math.abs(n)}</span><span className="s11 nowrap">Balance {r.balance[prod] ?? 0}</span></div>
          </article>
        );
      })}
      {!rows.length && <div className="s13">No stock movements between these dates.</div>}
      <div className="close"><strong>Closing · {dateLabel(d.to)}</strong><span>{d.closing[prod] ?? 0} bottles</span></div>
    </>
  );
}
