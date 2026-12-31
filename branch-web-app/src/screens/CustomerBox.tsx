import { lazy, Suspense, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Customer, getCustomer } from '../data';
import { fmt } from '../format';
import { LoadErr, useUi } from '../ui';

const Scanner = lazy(() => import('./Scanner'));
export interface Picked { number: string; name: string; status: string }

/** Scan the customer's QR or search by name, number or mobile; then his balance and bottles. */
export default function CustomerBox({ required, who, customer: c, error, onPick, onType }: { required: boolean; who: Picked | null; customer: Customer | null; error: unknown; onPick: (p: Picked | null) => void; onType: (text: string) => void }) {
  const ui = useUi(), qc = useQueryClient();
  const [q, setText] = useState(who?.name ?? '');
  const setQ = (v: string) => { setText(v); onType(v); };
  const [scan, setScan] = useState(false);
  const text = q.trim();
  const { data, error: searchErr, isFetched } = useQuery({ queryKey: ['branch', 'search', text], queryFn: () => api<{ rows: (Picked & { id: string; phone: string })[] }>('/customers', { query: { q: text, take: 6 } }), enabled: !who && text.length >= 2 });
  const hits = who || text.length < 2 ? [] : (data?.rows ?? []).filter((h) => h.status !== 'REJECTED').slice(0, 5);
  const pick = (p: Picked) => { setQ(p.name); onPick({ number: p.number, name: p.name, status: p.status }); };
  const scanned = async (number: string) => {
    const x = await getCustomer(number);
    qc.setQueryData(['branch', 'customer', number], x);
    setScan(false); pick(x); ui.toast(`${x.name} · ${x.number} scanned.`);
  };
  return (
    <section className="card pad12">
      {!who && (
        <>
          <button className="scan-btn" onClick={() => setScan(true)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></svg>Scan customer QR
          </button>
          <div className="or"><i />or search<i /></div>
        </>
      )}
      <label className="field g4">{required ? 'Customer · scan QR or type ID, number, name or IDN' : 'Customer (optional) · leave empty for walk-in'}
        <input type="search" className="in h44" value={q} onChange={(e) => { setQ(e.target.value); if (who) onPick(null); }} placeholder={required ? 'Find the customer' : 'Walk-in customer'} />
      </label>
      {hits.map((h) => <button key={h.id} className="hit" onClick={() => pick(h)}>{h.name} · {h.number} · {h.phone}</button>)}
      {!who && text.length >= 2 && isFetched && !hits.length && !searchErr && <span className="s12">No customer found.{required ? '' : ' Clear the box for a walk-in.'}</span>}
      <LoadErr error={searchErr ?? error} />
      {who && c && (
        <div className="cust">
          <div className="col2">
            <span className="t14b">{c.name}</span>
            <span className="s12">{[c.number, c.idn, `${c.bottles} × 19L on rent`].filter(Boolean).join(' · ')}</span>
            <span className="t12">{c.waterBalance < 0 ? 'Advance' : 'Balance'} <strong style={{ color: c.waterBalance > c.creditLimit ? '#B42318' : '#0F2A33' }}>PKR {fmt(Math.max(0, Math.abs(c.waterBalance)))}</strong> · limit PKR {fmt(c.creditLimit)}</span>
          </div>
          <button onClick={() => { setQ(''); onPick(null); }}>Clear</button>
        </div>
      )}
      {scan && <Suspense><Scanner onCode={scanned} onClose={() => setScan(false)} /></Suspense>}
    </section>
  );
}
