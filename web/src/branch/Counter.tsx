import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { patch, post } from '../api';
import { pkr } from '../format';
import { Entry, newId, num, useCustomer, useHome, useRefresh } from './data';
import { FindCustomer } from './FindCustomer';
import { Bar, Icon, LockNote, Main, NumInput, Pushed, Seg, Stepper, useUi } from './kit';

/**
 * Water refills, or bottles and caps from the branch's stock: walk-in (pays in full) or account customer (can pay later).
 * With `entry` it corrects one the rep already saved.
 */
export default function Counter({ group, entry }: { group: 'refill' | 'sell'; entry?: Entry }) {
  const ui = useUi();
  const nav = useNavigate();
  const refresh = useRefresh();
  const { data: home } = useHome();
  const old = entry?.edit;
  const [who, setWho] = useState(old?.customer ? 'account' : 'walkin');
  const [cust, setCust] = useState<string | null>(old?.customer ?? null);
  const [q, setQ] = useState<Record<string, number>>(Object.fromEntries((old?.items ?? []).map((i) => [i.productId, i.qty])));
  const [cash, setCash] = useState<number | ''>(old?.customer ? old.cash : '');
  const [fullCash, setFullCash] = useState(!old || (old.cash ?? 0) === (old.bill ?? entry?.amount ?? 0));
  const [charged, setCharged] = useState<number | ''>(old?.bill ?? entry?.amount ?? '');
  const id = useRef(newId());
  const acc = who === 'account';
  const c = useCustomer(acc ? cust : null).data;
  const items = (home?.products ?? []).filter((p) => p.group === group).map((p) => {
    const had = old?.items?.find((i) => i.productId === p.id)?.qty ?? 0; // when correcting, what was sold goes back first
    return { ...p, price: (acc && c ? c.rates[p.id] : p.price) ?? null, stock: p.stock == null ? null : p.stock + had, qty: q[p.id] ?? 0 };
  });
  const listBill = items.reduce((s, i) => s + i.qty * (i.price ?? 0), 0);
  const refill = group === 'refill', openLitres = refill ? (q.OPEN ?? 0) : 0, flex = openLitres > 0;
  const minBill = Math.max(1, listBill - 10), maxBill = listBill + 10;
  const bill = flex && charged !== '' ? charged : listBill;
  const paid = !acc ? bill : refill && fullCash ? bill : cash || 0;
  const text = items.filter((i) => i.qty).map((i) => (i.id === 'OPEN' ? i.qty + ' L open' : `${i.qty} × ${i.name.replace(' refill', '')}`)).join(', ');
  const pick = (n: string | null) => { setCust(n); setCash(''); setFullCash(true); setCharged(''); };
  const back = entry ? '/entries' : '/';
  const most = c ? Math.max(0, c.waterBalance + bill) + c.overpayLimit : 0;
  const tooMuch = !entry && acc && !!c && paid > most;
  const badBill = flex && (bill < minBill || bill > maxBill);
  const setQty = (productId: string, v: number) => { setQ({ ...q, [productId]: v }); setCharged(''); };

  const save = async () => {
    // refused sales are reported, so the customer and the owner hear about them
    if (acc && c.blocked && !entry) { await post('/branch/blocked-sales', { customerId: c.id }).catch(() => {}); ui.fail(new Error(c.blocked)); return; }
    ui.ask({ title: entry ? `Save changes to ${entry.ref}?` : refill ? 'Save water refill?' : 'Save bottle sale?', lines: [['Customer', acc ? c.name : 'Walk-in'], [refill ? 'Filled' : 'Sold', text], ['Bill', pkr(bill)], ['Cash received', pkr(paid)]], ok: entry ? 'Save changes' : 'Save' }, async () => {
      const body = { items: items.filter((i) => i.qty).map((i) => ({ productId: i.id, qty: i.qty })), cash: paid, ...(refill ? { bill } : {}) };
      try {
        if (entry) { await patch('/branch/entries/' + entry.id, { ...body, customerId: acc ? c.id : null }); ui.toast(entry.ref + ' corrected.'); }
        else { const r = await post('/branch/counter-sales', { ...body, customerId: acc ? c.id : undefined, clientId: id.current }); ui.toast(`${r.ref} saved · bill ${pkr(r.bill)}`); }
        refresh(); nav(back);
      } catch (e) { ui.fail(e); refresh(); }
    });
  };

  const ready = !acc || !!c;
  return (
    <Pushed title={entry ? `Correct ${entry.ref}` : refill ? 'Water refill' : 'Sell bottles'} back={back}>
      <Main>
        {home?.closed && !entry && <LockNote />}
        <Seg value={who} onChange={(v) => { setWho(v); pick(null); }} data={[['walkin', 'Walk-in'], ['account', 'Account customer']]} />
        {acc && <FindCustomer number={cust} onPick={pick} />}
        {ready && <section className="cbb-card rows">{items.map((i) => {
          const price = i.price == null ? 'No price set' : pkr(i.price) + (i.id === 'OPEN' ? ' a litre' : i.stock != null ? '' : ' each');
          return (
            <div className="cbb-item" key={i.id}><span className="cbb-disc"><Icon name={i.id === 'OPEN' ? 'drop' : 'bottle'} size={i.id.endsWith('13') ? 19 : 23} stroke={1.7} /></span><div className="cbb-stack grow"><b>{i.id === 'OPEN' ? 'Open water' : i.name}</b><span className="cbb-sub">{price}{i.stock != null && <> · <span style={{ color: i.stock ? undefined : 'var(--red)' }}>{Math.max(0, i.stock)} in stock</span></>}</span></div>
              {i.id === 'OPEN' ? <div className="cbb-unit w"><NumInput aria-label="Litres of open water" disabled={i.price == null} value={i.qty || ''} onChange={(v) => setQty(i.id, v || 0)} /><span>litres</span></div> : <Stepper name={i.name} value={i.qty} max={i.price == null ? 0 : i.stock ?? 999} onChange={(v) => setQty(i.id, v)} />}</div>
          );
        })}
          {flex && <label className="cbb-inline">Charge (PKR)<NumInput value={charged === '' ? listBill : charged} onChange={(v) => setCharged(v === '' ? '' : v)} /></label>}
          {flex && <span className="cbb-help">Open litres can be charged PKR 10 more or less, from {pkr(minBill)} to {pkr(maxBill)}.</span>}
        </section>}
        {!acc && <span className="cbb-help">Walk-in customers pay the full bill in cash.</span>}
        {acc && c && refill && (
          <section className="cbb-card">
            <label className="cbb-inline"><input type="checkbox" checked={fullCash} onChange={(e) => { setFullCash(e.target.checked); if (!e.target.checked) setCash(''); }} /> Full cash received</label>
            {!fullCash && <Pay c={c} bill={bill} cash={cash} setCash={setCash} editing={!!entry} most={tooMuch ? most : null} />}
            {fullCash && !entry && <span className="cbb-after">The full charged amount is collected in cash.</span>}
          </section>
        )}
        {acc && c && !refill && <Pay c={c} bill={bill} cash={cash} setCash={setCash} editing={!!entry} most={tooMuch ? most : null} />}
      </Main>
      {ready && <Bar label={'Bill' + (text ? ' · ' + text : '')} value={pkr(bill)} action={entry ? 'Save changes' : 'Save sale'} disabled={!bill || tooMuch || badBill || (home?.closed && !entry)} onClick={save} />}
    </Pushed>
  );
}

/** Cash from an account customer (can be 0). It pays the water bill first, then the deposit due, then becomes an advance: same split as the API. */
function Pay({ c, bill, cash, setCash, editing, most }: { c: any; bill: number; cash: number | ''; setCash: (v: number | '') => void; editing: boolean; most: number | null }) {
  const paid = cash || 0, due = c.waterBalance + bill;
  const water = Math.min(paid, Math.max(0, due)), deposit = Math.min(paid - water, Math.max(0, c.depositDue)), left = due - water - (paid - water - deposit);
  const quick: [number, string][] = [[0, 'Pay later']];
  if (bill) quick.push([bill, 'Bill ' + num(bill)]);
  if (c.waterBalance > 0 && !editing) quick.push([due, (bill ? 'Bill + old ' : 'Old balance ') + num(due)]);
  return (
    <section className="cbb-card">
      <label className="cbb-inline">Cash received<NumInput value={cash} onChange={setCash} /></label>
      <div className="cbb-opts fill">{quick.map(([v, l]) => <button key={l} className="cbb-opt" aria-pressed={paid === v} onClick={() => setCash(v)}>{l}</button>)}</div>
      {most != null ? <span className="cbb-msg" style={{ color: 'var(--red)' }}>At most {pkr(most)} can be taken: the bill plus {pkr(c.overpayLimit)}.</span>
        : editing ? <span className="cbb-after">The customer's balance is worked out again when you save.</span>
        : <span className="cbb-after">After this sale: water bill {left > 0 ? 'owes ' + pkr(left) : left < 0 ? 'advance ' + pkr(left) : 'settled'}{deposit ? `, ${pkr(deposit)} goes to the deposit` : ''}.</span>}
    </section>
  );
}
