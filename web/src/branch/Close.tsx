import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, post } from '../api';
import { pkr, timeLabel, todayPk } from '../format';
import { dayText, num, useRefresh } from './data';
import { Bar, Icon, Main, NumInput, Pushed, useUi } from './kit';

const L = (v: number) => num(v) + ' L';
const off = (d: number) => (d ? `${num(d)} ${d < 0 ? 'short' : 'over'}` : 'None');

/** Counts cash, stock and the water meter, then locks the rep's day. Only the owner reopens it. */
export default function Close() {
  const ui = useUi();
  const refresh = useRefresh();
  const today = todayPk();
  const { data: d, error } = useQuery({ queryKey: ['branch', 'close', today], queryFn: () => api('/branch/close') });
  const [cash, setCash] = useState<number | ''>('');
  const [stock, setStock] = useState<Record<string, number | ''>>({});
  const [reading, setReading] = useState<number | '' | null>(null); // null = a reading already saved today
  const [why, setWhy] = useState('');
  if (!d) return <Pushed title="Close day" back="/"><Main>{error ? <div className="cbb-note bad" role="alert">{(error as Error).message}</div> : <span className="cbb-help">Loading…</span>}</Main></Pushed>;
  if (d.closed) return <Closed d={d} />;

  const m = d.meter, now = reading === null ? m?.saved ?? '' : reading;
  const cashDiff = cash === '' ? 0 : cash - d.cash.inHand;
  const pumped = m && now !== '' ? now - m.open : 0, diff = pumped - (m?.sold ?? 0), low = !!m && now !== '' && now < m.lowest, over = !!m && now !== '' && !low && Math.abs(diff) > m.allowed;
  const count = (p: any) => stock[p.productId] ?? '';
  const missing = cash === '' || d.stock.some((p: any) => p.expected && count(p) === '') || (m && (now === '' || low)) || (over && why.trim().length < 5);

  const close = () => ui.ask({
    title: `Close ${dayText(today)}?`, text: 'Your entries for the day are locked. Only the owner can reopen.', ok: 'Close day',
    lines: [['Cash counted', pkr(cash || 0)], ['Cash difference', cashDiff ? `PKR ${off(cashDiff)}` : 'None'], ...d.stock.map((p: any): [string, string] => [p.name, `${count(p) || 0} of ${p.expected}`]), ...(m ? [['Meter reading', L(Number(now))] as [string, string]] : [])],
  }, async () => {
    try {
      const r = await post('/day-close', { date: today, counts: { cash, stock: Object.fromEntries(d.stock.map((p: any) => [p.productId, count(p) || 0])), ...(m ? { meter: now, meterReason: why.trim() || undefined } : {}) } });
      ui.toast('Day closed.' + (r.shortage ? ` PKR ${off(r.shortage)} went to the shortage register.` : ''));
    } catch (e) { ui.fail(e); }
    refresh();
  });

  return (
    <Pushed title="Close day" back="/">
      <Main>
        <div className="cbb-between"><h1 className="cbb-title">{dayText(today)}</h1><span className="cbb-pill">Still open</span></div>
        <span className="cbb-help">{d.lastClosed ? `Last closed: ${dayText(d.lastClosed.date)} at ${timeLabel(d.lastClosed.at)}` : 'You have not closed a day yet.'}</span>
        {d.reopenReason && <div className="cbb-note">Reopened by the owner: {d.reopenReason}</div>}
        <section className="cbb-card">
          <h2 className="cbb-h2">Cash count</h2>
          <div className="cbb-between"><span style={{ color: 'var(--muted)' }}>As per the books</span><b>{pkr(d.cash.inHand)}</b></div>
          <label className="cbb-inline">Cash counted<NumInput value={cash} onChange={setCash} /></label>
          {cash !== '' && <div className={'cbb-result' + (cashDiff ? ' off' : '')}>{cashDiff ? `PKR ${off(cashDiff)}. It goes to the shortage register when you close.` : 'Matches the books.'}</div>}
          {d.cash.inTransit > 0 && <span className="cbb-help" style={{ padding: 0 }}>{pkr(d.cash.inTransit)} you handed over is still waiting to be accepted. Don't count it here.</span>}
        </section>
        {d.stock.length > 0 && <section className="cbb-card">
          <h2 className="cbb-h2">Stock count</h2>
          {d.stock.map((p: any) => { const v = count(p), x = v === '' ? 0 : v - p.expected; return <label className="cbb-inline" key={p.productId}><span className="cbb-stack">{p.name}<span className="cbb-sub" style={{ fontWeight: 400, color: x ? 'var(--amber)' : undefined }}>{p.expected} as per the books{x ? ` · ${off(x)}` : ''}{p.inTransit ? `, ${p.inTransit} more in transit` : ''}</span></span><NumInput value={v} onChange={(n) => setStock({ ...stock, [p.productId]: n })} /></label>; })}
          {d.stock.some((p: any) => count(p) !== '' && count(p) !== p.expected) && <div className="cbb-result off">The owner sees the difference and corrects the stock.</div>}
        </section>}
        {m && <section className="cbb-card">
          <h2 className="cbb-h2">Water meter</h2>
          <div className="cbb-between"><span style={{ color: 'var(--muted)' }}>Opening reading</span><b>{L(m.open)}</b></div>
          <div className="cbb-inline"><span>Closing reading</span><div className="cbb-unit grow" style={{ maxWidth: 180 }}><NumInput className="" placeholder="Meter now" aria-label="Closing meter reading in litres" value={now} onChange={setReading} /><span>litres</span></div></div>
          {low ? <span className="cbb-msg" style={{ color: 'var(--red)' }}>It can't be lower than the last reading, {L(m.lowest)}.</span> : now !== '' && <>
            <div className="cbb-between"><span style={{ color: 'var(--muted)' }}>Pumped · sold</span><b>{pumped < 0 ? '-' : ''}{L(pumped)} · {L(m.sold)}</b></div>
            <div className={'cbb-result' + (over ? ' off' : '')}>Difference {diff > 0 ? '+' : diff < 0 ? '-' : ''}{L(diff)}. {over ? 'More than' : 'Within'} the accepted {L(m.allowed)} ({m.pct}% of water sold).</div>
          </>}
          {over && <label className="cbb-field">Reason for the difference<input className="cbb-input" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Tank washed today" /></label>}
        </section>}
        <span className="cbb-help">Closing locks your entries for the day. Handovers still work after it.</span>
      </Main>
      <Bar action="Close the day" disabled={!!missing} onClick={close} />
    </Pushed>
  );
}

function Closed({ d }: { d: any }) {
  const c = d.counts ?? {}, gap = (c.cash ?? 0) - (c.cashExpected ?? c.cash ?? 0);
  const line = (k: string, v: string) => <div className="cbb-kv lg" key={k}><span>{k}</span><b>{v}</b></div>;
  return (
    <Pushed title="Close day" back="/">
      <Main>
        <section className="cbb-card flush">
          <div className="cbb-done"><i><Icon name="check" size={32} stroke={1.9} /></i><h1>Day closed</h1><span>{dayText(d.date)} · closed at {timeLabel(d.closedAt)}</span></div>
          {line('Cash counted', pkr(c.cash))}{line('Cash difference', gap ? `PKR ${off(gap)}` : 'None')}
          {Object.entries(c.stock ?? {}).map(([k, s]: any) => line(s.name, `${s.counted} of ${s.expected}`))}
          {c.meter && <>{line('Meter reading', L(c.meter.reading))}{line('Meter difference', `${c.meter.diff > 0 ? '+' : c.meter.diff < 0 ? '-' : ''}${L(c.meter.diff)}${c.meter.reason ? ' · ' + c.meter.reason : ''}`)}</>}
        </section>
        <span className="cbb-help">Your entries for today are locked. If something is wrong, ask the owner to reopen the day.</span>
      </Main>
    </Pushed>
  );
}
