import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateLabel, pkr, timeLabel, todayPk } from '../format';
import { addDays, dayText, Entry, itemsText, num } from './data';
import { Icon, IconName, Main, Pushed, Seg } from './kit';
import Counter from './Counter';
import { Expense, Payment } from './Cash';

const LABEL: Record<string, [string, IconName]> = {
  counterSale: ['Water refill', 'drop'], bottleSale: ['Bottles sold', 'cart'], payment: ['Cash collected', 'wallet'], rental: ['Rented out', 'bottle'], bottlesBack: ['Received back', 'back2'], refund: ['Cash given', 'out'],
  expense: ['Expense', 'out'], handover: ['Cash handover', 'swap'], stockHandover: ['Stock handover', 'swap'], shortage: ['Cash difference', 'lock'], stockAdjust: ['Count corrected', 'edit'], stockPurchase: ['Stock bought', 'cart'],
};
const name = (t: string) => LABEL[t]?.[0] ?? 'Entry';
const signed = (v: number) => (v > 0 ? '+ ' : v < 0 ? '- ' : '') + num(v);

/** One entry: what it was, who with, what it did to the cash. Tap to correct it while that day is open. */
function Row({ r, day }: { r: Entry; day?: boolean }) {
  const nav = useNavigate();
  const sale = r.type === 'counterSale' || r.type === 'bottleSale', note = r.type === 'payment' ? '' : itemsText(r.note);
  const body = <>
    <span className="cbb-disc"><Icon name={LABEL[r.type]?.[1] ?? 'wallet'} size={18} /></span>
    <div className="cbb-stack grow"><b>{name(r.type)}{r.other ? ' · ' + r.other : ''}</b>{note && <span className="cbb-after">{note}{sale && r.amount !== r.move ? ` · bill ${pkr(r.amount)}` : ''}</span>}<span className="cbb-sub">{day ? dayText(r.date) + ', ' : ''}{timeLabel(r.createdAt)} · {r.ref}{r.edited ? ' · corrected' : ''}</span></div>
    <div className="cbb-stack amt"><strong>{r.move ? signed(r.move) : 'No cash'}</strong><span className="cbb-sub">Bal {r.balance < 0 ? '-' : ''}{num(r.balance)}</span>{r.edit && <span className="cbb-editable"><Icon name="edit" size={13} />Correct</span>}{r.locked && <span className="cbb-sub">Locked</span>}</div>
  </>;
  const cls = 'cbb-row' + (r.move < 0 ? ' out' : r.move ? '' : ' none');
  return r.edit ? <button className={cls} onClick={() => nav('/entries/edit', { state: { entry: r } })}>{body}</button> : <div className={cls}>{body}</div>;
}

export function Entries() {
  const { data: d } = useQuery({ queryKey: ['branch', 'entries', todayPk()], queryFn: () => api<{ date: string; opening: number; salesToday: number; count: number; rows: Entry[] }>('/branch/entries') });
  return (
    <Pushed title="Today's entries" back="/">
      <Main>
        <section className="cbb-card flush"><div className="cbb-kv lg"><span>Sales today</span><b>{d ? pkr(d.salesToday) : '…'}</b></div><div className="cbb-kv lg"><span>Entries</span><b>{d?.count ?? '…'}</b></div></section>
        <section className="cbb-card flush">
          {d?.rows.map((r) => <Row key={r.id} r={r} />)}
          {d && !d.rows.length && <div className="cbb-row"><span className="cbb-sub">Nothing recorded today yet.</span></div>}
          <div className="cbb-foot"><span>Opening cash</span><b>{d ? pkr(d.opening) : '…'}</b></div>
        </section>
        <span className="cbb-help">You can correct your refills, sales, cash collected and expenses until you close the day. The number and time stay the same, and the old version is kept for the owner.</span>
      </Main>
    </Pushed>
  );
}

/** Opens the entry in the form it was made with. */
export function EditEntry() {
  const entry = (useLocation().state as { entry?: Entry } | null)?.entry;
  if (!entry?.edit) return <Navigate to="/entries" replace />;
  if (entry.type === 'payment') return <Payment entry={entry} />;
  if (entry.type === 'expense') return <Expense entry={entry} />;
  return <Counter group={entry.type === 'counterSale' ? 'refill' : 'sell'} entry={entry} />;
}

/** The rep's cash and the branch's stock between two dates, up to 90 days back. */
export function Ledger() {
  const today = todayPk(), min = addDays(today, -90);
  const [tab, setTab] = useState('cash');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const cash = tab === 'cash';
  const q = useQuery({ queryKey: ['branch', 'ledger', tab, from, to], queryFn: () => api(cash ? '/branch/ledger' : '/branch/stock-ledger', { query: { from, to } }), enabled: !!from && !!to && from <= to });
  const d = q.data;
  const presets: [string, string][] = [['Today', today], ['7 days', addDays(today, -6)], ['This month', today.slice(0, 8) + '01'], ['90 days', min]];
  return (
    <Pushed title="My ledger" back="/">
      <Main>
        <Seg value={tab} onChange={setTab} data={[['cash', 'Cash'], ['stock', 'Inventory']]} />
        <section className="cbb-card">
          <div className="cbb-two"><label className="cbb-field">From<input className="cbb-input" type="date" min={min} max={to || today} value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="cbb-field">To<input className="cbb-input" type="date" min={from || min} max={today} value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
          <div className="cbb-opts four">{presets.map(([l, f]) => <button key={l} className="cbb-opt" aria-pressed={from === f && to === today} onClick={() => { setFrom(f); setTo(today); }}>{l}</button>)}</div>
        </section>
        {q.error && <div className="cbb-note bad" role="alert">{(q.error as Error).message}</div>}
        {from > to && <div className="cbb-note bad">The start date is after the end date.</div>}
        {d && cash && d.rows && !d.products && <section className="cbb-card flush">
          <div className="cbb-foot"><span>Opening on {dateLabel(d.from)}</span><b>{d.opening < 0 ? '-' : ''}{pkr(d.opening)}</b></div>
          {d.rows.map((r: Entry) => <Row key={r.id} r={r} day />)}
          {!d.rows.length && <div className="cbb-row"><span className="cbb-sub">No cash moved in these days.</span></div>}
          <div className="cbb-foot"><span>Closing on {dateLabel(d.to)}</span><b>{d.closing < 0 ? '-' : ''}{pkr(d.closing)}</b></div>
          {d.inTransit > 0 && <div className="cbb-foot"><span>Of which in transit now</span><b>{pkr(d.inTransit)}</b></div>}
        </section>}
        {d?.products && !cash && <StockTable d={d} />}
      </Main>
    </Pushed>
  );
}

function StockTable({ d }: { d: any }) {
  const cells = (v: Record<string, number>, change = false) => d.products.map((p: any) => <span className="cbb-q" key={p.id} style={change && v[p.id] ? { color: v[p.id] > 0 ? 'var(--green)' : 'var(--red)' } : undefined}>{change ? (v[p.id] ? signed(v[p.id]) : '·') : v[p.id] ?? 0}</span>);
  return (
    <section className="cbb-card flush">
      <div className="cbb-foot"><span className="grow">Item</span>{d.products.map((p: any) => <span className="cbb-q" key={p.id}>{p.name.replace(' bottle', '')}</span>)}</div>
      <div className="cbb-foot"><span className="grow">Opening on {dateLabel(d.from)}</span>{cells(d.opening)}</div>
      {d.rows.map((r: any) => <div className="cbb-row" key={r.ref}><div className="cbb-stack grow"><b>{name(r.type)}{r.other ? ' · ' + r.other : ''}</b><span className="cbb-sub">{dayText(r.date)}, {timeLabel(r.createdAt)} · {r.ref}</span></div>{cells(r.change, true)}</div>)}
      {!d.rows.length && <div className="cbb-row"><span className="cbb-sub">No stock moved in these days.</span></div>}
      <div className="cbb-foot"><span className="grow">Closing on {dateLabel(d.to)}</span>{cells(d.closing)}</div>
    </section>
  );
}
