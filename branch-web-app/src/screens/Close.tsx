import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, errText, post } from '../api';
import { useRefresh } from '../data';
import { dateLabel, dayLabel, digits, fmt, signed, time12, todayPk, toNum } from '../format';
import { Err, LoadErr, useUi } from '../ui';

interface CloseInfo {
  date: string; closed: boolean; reopenReason: string | null; counts: any; lastClosed: { date: string; at: string } | null; cash: { inHand: number; inTransit: number };
  stock: { productId: string; name: string; expected: number }[]; meter: { lowest: number; open: number; sold: number; pct: number; allowed: number; saved: number | null } | null;
}

/** Counts cash, stock and the water meter, then locks the rep's day. Only the owner reopens it. */
export default function Close() {
  const nav = useNavigate(), ui = useUi(), refresh = useRefresh();
  const { data: d, error } = useQuery({ queryKey: ['branch', 'close', todayPk()], queryFn: () => api<CloseInfo>('/branch/close') });
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [meterIn, setMeterIn] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!d) return error ? <LoadErr error={error} /> : <span className="s13">Loading…</span>;

  // once closed, the screen shows what was counted
  const done = d.closed ? d.counts ?? {} : null;
  const row = (key: string, label: string, expected: number, counted?: number) => {
    const raw = done ? String(counted ?? expected) : typed[key] ?? String(expected);
    return { key, label, expected, raw, value: raw === '' ? expected : toNum(raw), diff: (raw === '' ? expected : toNum(raw)) - expected };
  };
  const rows = [
    row('cash', 'Cash in the drawer (PKR)', done?.cashExpected ?? d.cash.inHand, done?.cash),
    ...d.stock.map((s) => row(s.productId, s.name + ' in stock', done?.stock?.[s.productId]?.expected ?? s.expected, done?.stock?.[s.productId]?.counted)),
  ];
  const m = d.meter && (done?.meter ? { ...d.meter, ...done.meter } : d.meter);
  const meterText = !m ? '' : done ? String(done.meter?.reading ?? '') : meterIn ?? String(m.saved ?? m.open + m.sold);
  const reading = !m ? 0 : meterText === '' ? m.open + m.sold : toNum(meterText);
  const diff = m ? reading - m.open - m.sold : 0, low = !!m && !done && reading < m.lowest, over = !!m && Math.abs(diff) > m.allowed;
  const blocked = busy || low || (over && why.trim().length < 5);

  const close = async () => {
    if (blocked) return;
    setBusy(true); setErr('');
    try {
      const r = await post('/day-close', { date: d.date, counts: { cash: rows[0].value, stock: Object.fromEntries(rows.slice(1).map((x) => [x.key, x.value])), ...(m ? { meter: reading, meterReason: over ? why.trim() : undefined } : {}) } });
      ui.toast(`Day closed for ${dateLabel(d.date)}. Your entries are locked.` + (r.shortage ? ` Cash difference PKR ${signed(r.shortage)} posted.` : ''));
      setTyped({}); setMeterIn(null); setWhy('');
    } catch (e) { setErr(errText(e)); }
    await refresh();
    setBusy(false);
  };

  return (
    <>
      <section className="card last">
        <span className="s12">Last day closed</span>
        <span className="h18">{d.lastClosed ? `${dayLabel(d.lastClosed.date)} · ${time12(d.lastClosed.at)}` : 'Never'}</span>
        <span className="state" style={{ color: d.closed ? '#1C7A3E' : '#B45309' }}>{d.closed ? 'Today: closed and locked' : d.reopenReason ? 'Today: reopened by owner · ' + d.reopenReason : 'Today: still open'}</span>
      </section>
      <section className="card items">
        {rows.map((c) => (
          <div className="count" key={c.key}>
            <span className="t14b">{c.label}</span>
            <div><span>Expected {fmt(c.expected)}</span><input type="number" inputMode="numeric" min={0} aria-label={c.label} disabled={d.closed} value={c.raw} onChange={(e) => setTyped({ ...typed, [c.key]: digits(e.target.value) })} /><span className="diff" style={{ color: c.diff ? '#B42318' : '#1C7A3E' }}>{signed(c.diff)}</span></div>
          </div>
        ))}
        {m && (
          <div className="meter">
            <span className="t14b">Closing meter reading (litres)</span>
            <input type="number" inputMode="numeric" min={0} aria-label="Closing meter reading (litres)" disabled={d.closed} value={meterText} onChange={(e) => setMeterIn(digits(e.target.value))} />
            <span className="s12">Opening {fmt(m.open)} · pumped {fmt(reading - m.open)} · sold as per entries {fmt(m.sold)}</span>
            <div className={'verdict' + (over || low ? ' over' : '')}><span>Difference <strong>{signed(diff)} L</strong> · accepted ±{fmt(m.allowed)} L ({m.pct}%)</span><span className="flag">{over || low ? 'Over limit' : 'Within limit'}</span></div>
            {low && <Err>The reading cannot be lower than the previous one ({fmt(m.lowest)} L).</Err>}
            {over && !low && !d.closed && <label className="why">Reason for the difference (required to close)<textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. pipe leak at the filling point" /></label>}
            {done?.meter?.reason && <span className="s12">Reason: {done.meter.reason}</span>}
          </div>
        )}
      </section>
      <Err>{err}</Err>
      {!d.closed && <div className="two-btns"><button className="btn-cancel" onClick={() => nav('/')}>Cancel</button><button className="btn-post" onClick={close} disabled={blocked}>Close day and lock</button></div>}
      <span className="s12">Closing locks your entries for today. A cash count difference is posted as an adjustment for the owner to see.</span>
    </>
  );
}
