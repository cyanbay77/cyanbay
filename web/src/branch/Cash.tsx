import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, patch, post } from '../api';
import { dateLabel, pkr, timeLabel } from '../format';
import { Entry, newId, useCustomer, useHome, useRefresh } from './data';
import { FindCustomer } from './FindCustomer';
import { Bar, LockNote, Main, NumInput, Pushed, Seg, Stepper, useUi } from './kit';

/** Cash collected from a customer. Starts at his full balance. With `entry` it corrects one already saved. */
export function Payment({ entry }: { entry?: Entry }) {
  const ui = useUi();
  const nav = useNavigate();
  const refresh = useRefresh();
  const closed = !!useHome().data?.closed && !entry;
  const [cust, setCust] = useState<string | null>(entry?.edit?.customer ?? null);
  const [amount, setAmount] = useState<number | '' | null>(entry?.edit?.amount ?? null); // null = everything he owes
  const id = useRef(newId());
  const c = useCustomer(cust).data;
  const water = Math.max(0, c?.waterBalance ?? 0), deposit = Math.max(0, c?.depositDue ?? 0);
  const value = amount === null ? water || '' : amount, v = value || 0;
  const most = water + (c?.overpayLimit ?? 0), over = !entry && !!c && v > most;
  const toWater = Math.min(v, water), toDep = Math.min(v - toWater, deposit), adv = v - toWater - toDep;
  const back = entry ? '/entries' : '/';
  const save = () => ui.ask({ title: entry ? `Save changes to ${entry.ref}?` : 'Save cash received?', lines: [['Customer', c.name], ['Cash received', pkr(v)]], ok: entry ? 'Save changes' : 'Save' }, async () => {
    try {
      if (entry) { await patch('/branch/entries/' + entry.id, { customerId: c.id, amount: v }); ui.toast(entry.ref + ' corrected.'); }
      else { const r = await post('/branch/payments', { customerId: c.id, amount: v, clientId: id.current }); ui.toast(`${r.ref} saved · ${pkr(v)} from ${c.name}`); }
      refresh(); nav(back);
    } catch (e) { ui.fail(e); }
  });
  return (
    <Pushed title={entry ? `Correct ${entry.ref}` : 'Collect cash'} back={back}>
      <Main>
        {closed && <LockNote />}
        <FindCustomer number={cust} onPick={(n) => { setCust(n); if (!entry) setAmount(null); }} />
        {c && <section className="cbb-card form">
          <label className="cbb-field">Cash received (PKR)<NumInput className="big" value={value} onChange={setAmount} /></label>
          {!entry && water > 0 && <div className="cbb-opts"><button className="cbb-opt" aria-pressed={v === water} onClick={() => setAmount(water)}>Water bill {pkr(water)}</button>{deposit > 0 && <button className="cbb-opt" aria-pressed={v === water + deposit} onClick={() => setAmount(water + deposit)}>With deposit {pkr(water + deposit)}</button>}</div>}
          {over ? <span className="cbb-msg" style={{ color: 'var(--red)' }}>At most {pkr(most)} can be taken: the bill plus {pkr(c.overpayLimit)}.</span>
            : entry ? <span className="cbb-after">The customer's balance is worked out again when you save.</span>
            : v > 0 && <span className="cbb-after">{[toWater && `${pkr(toWater)} to the water bill`, toDep && `${pkr(toDep)} to the deposit`, adv && `${pkr(adv)} kept as advance`].filter(Boolean).join(', ')}.</span>}
        </section>}
      </Main>
      {c && <Bar action={(entry ? 'Save changes' : 'Save') + (v ? ' · ' + pkr(v) : '')} disabled={!v || over || closed} onClick={save} />}
    </Pushed>
  );
}

/** Expense paid from the rep's cash; never more than he holds. */
export function Expense({ entry }: { entry?: Entry }) {
  const ui = useUi();
  const nav = useNavigate();
  const refresh = useRefresh();
  const { data: h } = useHome();
  const closed = !!h?.closed && !entry;
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/expense-categories') });
  const [cat, setCat] = useState<string | null>(entry?.edit?.category ?? null);
  const [amount, setAmount] = useState<number | ''>(entry?.edit?.amount ?? '');
  const [note, setNote] = useState(entry?.edit?.note ?? '');
  const id = useRef(newId());
  const left = (h?.cash.inHand ?? 0) + (entry?.edit?.amount ?? 0) - (amount || 0);
  const back = entry ? '/entries' : '/';
  const save = () => ui.ask({ title: entry ? `Save changes to ${entry.ref}?` : 'Save expense?', lines: [['Category', cats.data?.find((c) => c.code === cat)?.name], ['What for', note.trim()], ['Amount', pkr(amount || 0)]], ok: entry ? 'Save changes' : 'Save' }, async () => {
    const body = { amount, category: cat, note: note.trim() };
    try {
      if (entry) { await patch('/branch/entries/' + entry.id, body); ui.toast(entry.ref + ' corrected.'); }
      else { const r = await post('/branch/expenses', { ...body, clientId: id.current }); ui.toast(`${r.ref} saved · ${pkr(amount || 0)} expense`); }
      refresh(); nav(back);
    } catch (e) { ui.fail(e); }
  });
  return (
    <Pushed title={entry ? `Correct ${entry.ref}` : 'Add expense'} back={back}>
      <Main>
        {closed && <LockNote />}
        <section className="cbb-card form">
          <div className="cbb-stack gap"><span className="cbb-field">Category</span><div className="cbb-opts">{(cats.data ?? []).map((c) => <button key={c.code} className="cbb-opt" aria-pressed={c.code === cat} onClick={() => setCat(c.code)}>{c.name}</button>)}</div></div>
          <label className="cbb-field">Amount (PKR)<NumInput className="big" value={amount} onChange={setAmount} /></label>
          <label className="cbb-field">What for<input className="cbb-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tap washer for the filling point" /></label>
        </section>
        {h && <span className="cbb-help" style={{ color: left < 0 ? 'var(--red)' : undefined }}>{left < 0 ? `This is ${pkr(left)} more than the cash with you.` : `Paid from your cash. You will have ${pkr(left)} left.`}</span>}
      </Main>
      <Bar action={entry ? 'Save changes' : 'Save expense'} disabled={!cat || !amount || note.trim().length < 3 || !h || left < 0 || closed} onClick={save} />
    </Pushed>
  );
}

const DONE: Record<string, [string, string]> = { ACCEPTED: ['Accepted', 'var(--green)'], REJECTED: ['Rejected', 'var(--red)'], CANCELLED: ['Cancelled', 'var(--muted)'] };

/** Handovers sent to the rep (accept or reject), his own still waiting (cancel), and the ones already settled. */
export function Handovers() {
  const ui = useUi();
  const nav = useNavigate();
  const refresh = useRefresh();
  const { data: h } = useHome();
  const list = useQuery({ queryKey: ['branch', 'handovers'], queryFn: () => api<any[]>('/handovers'), refetchInterval: 30_000 });
  const act = async (x: any, path: string, body: object, done: string) => { try { await post(`/handovers/${x.id}/${path}`, body); ui.toast(`${x.ref} ${done}.`); } catch (e) { ui.fail(e); } refresh(); };
  const accept = (x: any) => ui.ask({ title: `Accept ${x.what}?`, text: `From ${x.from}. Count it first: once accepted, it is yours.`, ok: 'Accept' }, () => act(x, 'accept', {}, 'accepted'));
  const reject = (x: any) => ui.ask({ title: `Reject ${x.what}?`, text: `It stays with ${x.from}.`, reason: 'Reason', ok: 'Reject', danger: true }, (reason) => act(x, 'reject', { reason }, 'rejected'));
  const cancel = (x: any) => ui.ask({ title: 'Cancel this handover?', text: `${x.ref} · ${x.what}. It stays with you.`, ok: 'Cancel handover', danger: true }, () => act(x, 'cancel', {}, 'cancelled'));
  const rows = list.data ?? [], mine = rows.filter((x) => x.canAccept), sent = rows.filter((x) => x.canCancel), done = rows.filter((x) => x.status !== 'OPEN').slice(0, 30);
  const late = (x: any) => (x.overdue ? ' · waiting over 24 hours' : '');
  return (
    <Pushed title="Handover" back="/">
      <Main>
        <section className="cbb-card"><div className="cbb-between"><div className="cbb-stack"><span className="cbb-sub">Cash with me</span><b className="cbb-total sm">{h ? pkr(h.cash.inHand) : '…'}</b></div><div className="cbb-stack" style={{ alignItems: 'flex-end' }}><span className="cbb-sub">In transit</span><b>{h ? pkr(h.cash.inTransit) : '…'}</b></div></div></section>
        {mine.length > 0 && <h2 className="cbb-h2">Sent to you</h2>}
        {mine.map((x) => <section className="cbb-card" key={x.id}><div className="cbb-stack"><b className="cbb-h2">{x.what}</b><span className="cbb-sub">{x.ref} · from {x.from} · {dateLabel(x.createdAt)} {timeLabel(x.createdAt)}{late(x)}</span>{x.note && <span className="cbb-after">{x.note}</span>}</div><div className="cbb-two"><button className="cbb-btn mid plain" onClick={() => reject(x)}>Reject</button><button className="cbb-btn mid" onClick={() => accept(x)}>Accept</button></div></section>)}
        {sent.length > 0 && <h2 className="cbb-h2">Waiting to be accepted</h2>}
        {sent.map((x) => <section className="cbb-waiting" key={x.id}><div className="cbb-stack grow"><b>{x.what} to {x.to}</b><span className="cbb-sub">{x.ref}{x.tid ? ' · ID ' + x.tid : ''} · {dateLabel(x.createdAt)} {timeLabel(x.createdAt)}{late(x)}</span></div><button className="cbb-link danger" onClick={() => cancel(x)}>Cancel</button></section>)}
        {done.length > 0 && <><h2 className="cbb-h2">Earlier</h2><section className="cbb-card flush">{done.map((x) => <div className="cbb-row" key={x.id}><div className="cbb-stack grow"><b>{x.what}</b><span className="cbb-sub">{x.ref} · {x.mine ? 'to ' + x.to : 'from ' + x.from} · {dateLabel(x.settledAt ?? x.createdAt)}{x.reason ? ' · ' + x.reason : ''}</span></div><b style={{ color: DONE[x.status][1] }}>{DONE[x.status][0]}</b></div>)}</section></>}
        {list.data && !rows.length && <span className="cbb-help">No handovers yet.</span>}
      </Main>
      <Bar action="New handover" onClick={() => nav('/handover/new')} />
    </Pushed>
  );
}

/** Hand over cash (to a person, or deposited into JazzCash / bank) or stock. It stays with the rep until accepted. */
export function HandOver() {
  const ui = useUi();
  const nav = useNavigate();
  const refresh = useRefresh();
  const { data: h } = useHome();
  const parties = useQuery({ queryKey: ['parties'], queryFn: () => api('/handovers/parties') });
  const [kind, setKind] = useState('CASH');
  const [to, setTo] = useState<string | null>(null);
  const [amount, setAmount] = useState<number | ''>('');
  const [tid, setTid] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const id = useRef(newId());
  const cash = kind === 'CASH', free = Math.max(0, h?.cash.inHand ?? 0), over = cash && !!h && (amount || 0) > free;
  const role = (x: any) => (x.role === 'OWNER' ? 'Business owner' : x.role === 'ADMIN' ? 'Admin' : x.branch ?? 'Branch rep');
  const people: { id: string; name: string; sub: string; account?: boolean }[] = !parties.data ? [] : cash
    ? [...parties.data.cash.map((x: any) => ({ id: x.id, name: x.name, sub: role(x) })), ...parties.data.accounts.map((x: any) => ({ id: x.id, name: x.name, sub: 'You deposited it', account: true }))]
    : parties.data.stock.map((x: any) => ({ id: x.holder, name: x.person ?? x.name, sub: x.person ? x.name : 'No one assigned yet' }));
  const who = people.find((p) => p.id === to);
  const stock = (h?.products ?? []).filter((p) => p.stock != null), items = stock.filter((p) => qty[p.id]).map((p) => ({ productId: p.id, qty: qty[p.id] }));
  const what = cash ? pkr(amount || 0) : stock.filter((p) => qty[p.id]).map((p) => `${qty[p.id]} × ${p.name}`).join(', ');
  const ok = !!who && !!h && !over && (cash ? !!amount && (!who.account || tid.trim().length >= 3) : items.length > 0);
  const send = () => ui.ask({ title: `Hand over ${what} to ${who!.name}?`, text: who!.account ? `The accountant or the owner confirms it when the money shows in the account (ID ${tid.trim()}).` : `It stays with you until ${who!.name} accepts it.`, ok: 'Hand over' }, async () => {
    try {
      await post('/handovers', { kind, note: note.trim() || undefined, clientId: id.current, ...(cash ? { amount, ...(who!.account ? { toAccount: who!.id, tid: tid.trim() } : { toUserId: who!.id }) } : { toHolder: who!.id, items }) });
      ui.toast(`Sent. Waiting for ${who!.account ? 'the accountant' : who!.name} to accept.`);
      refresh(); nav('/handover');
    } catch (e) { ui.fail(e); }
  });
  return (
    <Pushed title="New handover" back="/handover">
      <Main>
        <Seg value={kind} onChange={(v) => { setKind(v); setTo(null); }} data={[['CASH', 'Cash'], ['STOCK', 'Inventory']]} />
        <section className="cbb-card form">
          <div className="cbb-stack gap"><span className="cbb-field">Who receives it</span><div className="cbb-two">{people.map((p) => <button key={p.id} className="cbb-person" aria-pressed={p.id === to} onClick={() => setTo(p.id)}>{p.name}<span>{p.sub}</span></button>)}</div></div>
          {cash ? <div className="cbb-stack gap"><label className="cbb-field">Amount (PKR)<NumInput className="big" value={amount} onChange={setAmount} /></label>
            <div className="cbb-between"><span className="cbb-help" style={{ padding: 0, color: over ? 'var(--red)' : undefined }}>{!h ? 'Loading…' : over ? `Only ${pkr(free)} is free` : `${pkr(free)} free to hand over`}</span><button className="cbb-opt" disabled={!free} onClick={() => setAmount(free)}>All of it</button></div></div>
            : <div className="cbb-rows-in">{stock.map((p) => <div className="cbb-item" key={p.id}><div className="cbb-stack grow"><b>{p.name}</b><span className="cbb-sub">{Math.max(0, p.stock!)} in stock</span></div><Stepper name={p.name} value={qty[p.id] ?? 0} max={Math.max(0, p.stock!)} onChange={(v) => setQty({ ...qty, [p.id]: v })} /></div>)}</div>}
          {who?.account && <label className="cbb-field">{who.id === 'jazz' ? 'JazzCash transaction ID (TID)' : 'Bank deposit reference'}<input className="cbb-input" value={tid} onChange={(e) => setTid(e.target.value)} /></label>}
          <label className="cbb-field">Note (optional)<input className="cbb-input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </section>
      </Main>
      <Bar action={'Hand over' + (cash && amount ? ' ' + pkr(amount) : '')} disabled={!ok} onClick={send} />
    </Pushed>
  );
}
