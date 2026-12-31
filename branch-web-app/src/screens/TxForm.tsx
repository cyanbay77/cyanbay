import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, errText, patch, post } from '../api';
import { Customer, Entry, newId, useCategories, useCustomer, useHome, useRefresh } from '../data';
import { digits, fmt, money, time12, toNum } from '../format';
import { FORMS, FormKey } from '../forms';
import { useLocationState } from '../location';
import { Choice, Err, LoadErr, Svg, useUi } from '../ui';
import CustomerBox, { Picked } from './CustomerBox';
import { Locked } from './Home';

export function NewForm() {
  const key = useParams().form as FormKey;
  return FORMS[key] ? <TxForm key={key} fk={key} /> : <Navigate to="/" replace />;
}

/** Opens a saved entry in the form it was made with. */
export function EditForm() {
  const s = useLocation().state as { entry: Entry; form: FormKey } | null;
  return s?.entry.edit ? <TxForm fk={s.form} entry={s.entry} /> : <Navigate to="/" replace />;
}
export const formOf = (e: Entry): FormKey => (e.type === 'counterSale' ? 'refill' : e.type === 'bottleSale' ? 'sell' : e.type === 'payment' ? 'payment' : 'expense');

const DEP = 'DEP';

function TxForm({ fk, entry }: { fk: FormKey; entry?: Entry }) {
  const F = FORMS[fk], old = entry?.edit ?? null;
  const nav = useNavigate(), ui = useUi(), refresh = useRefresh(), loc = useLocationState();
  const { data: home, error: homeErr } = useHome();
  const cats = useCategories().data ?? [];

  const [who, setWho] = useState<Picked | null>(old?.customer ? { number: old.customer, name: entry!.other, status: 'ACTIVE' } : null);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries((old?.items ?? []).map((i) => [i.productId, i.qty])));
  const [cash, setCash] = useState(!old ? '' : fk === 'payment' || fk === 'expense' ? String(old.amount ?? '') : old.customer || fk === 'refill' ? String(old.cash ?? '') : '');
  const [fullCash, setFullCash] = useState(fk !== 'refill' || !old || (old.cash ?? 0) === (old.bill ?? entry?.amount ?? 0));
  const [chargedStr, setChargedStr] = useState(old && fk === 'refill' ? String(old.bill ?? entry?.amount ?? '') : '');
  const [cat, setCat] = useState(old?.category ?? 'exp:fuel');
  const [note, setNote] = useState(fk === 'expense' ? old?.note ?? '' : '');
  const [typed, setTyped] = useState(''); // what is in the search box
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newId());

  const pending = who?.status === 'PENDING';
  const cq = useCustomer(who && !pending ? who.number : null);
  const c = who ? cq.data ?? null : null;

  const sale = fk === 'refill' || fk === 'sell', isDep = fk === 'rent' || fk === 'return';
  // correcting an entry: what it sold goes back to stock first
  const had = (id: string) => old?.items?.find((i) => i.productId === id)?.qty ?? 0;
  const items = !sale ? [] : (home?.products ?? []).filter((p) => p.group === fk).map((p) => ({ ...p, price: (c ? c.rates[p.id] : p.price) ?? null, stock: p.stock == null ? null : Math.max(0, p.stock) + had(p.id), qty: qty[p.id] ?? 0 }));
  const bottles = qty[DEP] ?? 0;
  const total = isDep ? bottles * (c?.depositRate ?? 0) : items.reduce((s, i) => s + i.qty * (i.price ?? 0), 0);
  const openLitres = fk === 'refill' ? (qty.OPEN ?? 0) : 0, flex = openLitres > 0;
  const minBill = Math.max(1, total - 10), maxBill = total + 10;
  const charged = fk === 'refill' && flex && chargedStr !== '' ? toNum(chargedStr) : total;
  // the balance shown by the API still includes the entry being corrected, so the API alone checks limits for that customer
  const sameCust = !!old && !!c && old.customer === c.number;
  const bal = c?.waterBalance ?? 0;
  const cashNum = fk === 'refill' ? (fullCash ? charged : cash !== '' ? toNum(cash) : 0) : cash !== '' ? toNum(cash) : fk === 'expense' || fk === 'payment' || c || isDep || fk === 'give' ? 0 : total;
  const inHand = home?.cash.inHand ?? 0;
  const depDue = Math.max(0, c?.depositDue ?? 0), refundable = Math.max(0, -(c?.depositDue ?? 0)); // refundable only once a return is approved
  const water = Math.max(0, bal), advance = Math.max(0, -bal), walletGive = refundable + advance, payable = water + depDue, givesCash = fk === 'return' || fk === 'give';
  const dueBill = fk === 'refill' ? charged : total;
  const most = c ? Math.max(0, bal + dueBill) + (fk === 'payment' ? depDue : 0) + c.overpayLimit : 0;
  const rentMost = Math.max(0, (c?.depositDue ?? 0) + total);
  const short = items.find((i) => i.stock != null && i.qty > i.stock);
  const withCust = c ? c.bottles - c.returnsWaiting : 0;
  const refused = !!c && !sameCust && !!c.blocked && ((sale && dueBill > 0) || (fk === 'rent' && c.status === 'DEACTIVATED'));

  let block = '';
  if (pending) block = who!.name + ' is waiting for owner approval.';
  else if (F.cust === 'required' && !who) block = 'Pick the customer first.';
  else if (!who && sale && typed.trim() && total > 0) block = 'Tap the customer in the list above, or clear the search box for a walk-in.';
  else if (flex && (charged < minBill || charged > maxBill)) block = `The refill amount can be PKR ${fmt(minBill)} to PKR ${fmt(maxBill)}.`;
  else if (!who && sale && cash !== '' && cashNum > dueBill) block = `Walk-in customers pay exactly PKR ${fmt(dueBill)}. They can’t pay more than what is due.`;
  else if (fk === 'refill' && !who && dueBill > 0 && cashNum !== dueBill) block = `Walk-in sales are cash only. Collect PKR ${fmt(dueBill)}.`;
  else if (fk === 'sell' && !who && total > 0 && cashNum < total) block = `Walk-in sales are cash only. Collect PKR ${fmt(total)}.`;
  else if (fk === 'expense' && home && cashNum > inHand + (old?.amount ?? 0)) block = `You hold only PKR ${fmt(inHand)}. An expense can’t be more than the cash with you.`;
  else if (c && !sameCust && (fk === 'payment' || sale) && cashNum > most) block = `At most PKR ${fmt(most)} can be taken: ${fk === 'payment' && depDue ? 'the water bill and bottle deposit' : 'the bill'} plus PKR ${fmt(c.overpayLimit)} allowed over and above it. Anything above the bill is kept as the customer’s advance.`;
  else if (short) block = `Only ${short.stock} × ${short.name} in stock.`;
  else if (refused) block = c!.blocked + (c!.status === 'DEACTIVATED' ? ' The owner has been notified.' : ' The customer was sent a notification: "Due to your overdue balance, we are sorry that we are not able to make the sale."');
  else if (fk === 'return' && c && bottles > withCust) block = `${c.name} has only ${withCust} × 19L bottles.` + (c.returnsWaiting ? ` ${c.returnsWaiting} more wait for approval.` : '');
  else if (fk === 'rent' && c && bottles && cashNum > rentMost) block = `At most PKR ${fmt(rentMost)} can be taken: the bottle deposit due.`;
  else if (fk === 'return' && c && cashNum > refundable) block = refundable ? `Only PKR ${fmt(refundable)} of the deposit can be given back.` : `${c.name} has no approved deposit to give back. Cash can be given once the owner or admin approves the bottle return.`;
  else if (fk === 'give' && c && cashNum > walletGive) block = walletGive ? `Only PKR ${fmt(walletGive)} can be given. ${c.name}'s wallet cannot go below PKR 0.` : `${c.name} has no wallet balance to give back.` + (c.returnsWaiting ? ' Cash can be given once the owner or admin approves the bottle return.' : '');
  else if (givesCash && home && cashNum > inHand) block = `You hold only PKR ${fmt(inHand)}. You can’t give more than the cash with you.`;
  else if (fk === 'expense' && cashNum > 0 && note.trim().length < 3) block = 'Write what it was for.';

  // a refused sale is reported once, so the customer and the owner hear about it
  const told = useRef('');
  const refusedId = refused ? c!.id : '';
  useEffect(() => { if (refusedId && told.current !== refusedId) { told.current = refusedId; post('/branch/blocked-sales', { customerId: refusedId }).catch(() => { told.current = ''; }); } }, [refusedId]);

  const ready = !!home && (!who || !!c) && (fk === 'expense' || fk === 'payment' || fk === 'give' ? cashNum > 0 : isDep ? bottles > 0 : dueBill > 0);
  const locOk = loc === 'on' || loc === 'waiting' || loc === 'unavailable';
  const canPost = ready && !block && !home!.closed && locOk && !busy;
  const change = (f: () => void) => { f(); setErr(''); };
  const step = (id: string, d: number) => change(() => { setQty((q) => ({ ...q, [id]: Math.max(0, (q[id] ?? 0) + d) })); setChargedStr(''); });
  const pick = (p: Picked | null) => change(() => { setWho(p); setChargedStr(''); if (!old) { setCash(''); if (fk === 'refill') setFullCash(true); } });
  const setFull = (on: boolean) => change(() => { setFullCash(on); if (!on) setCash(''); });
  const setOpen = (n: number) => change(() => { setQty({ ...qty, OPEN: n }); setChargedStr(''); });

  const save = async () => {
    if (!canPost) return;
    if (sale && !c && cashNum < dueBill) return setErr(`Walk-in sales are cash only. Collect PKR ${fmt(dueBill)}.`);
    setBusy(true); setErr('');
    const lines = items.filter((i) => i.qty).map((i) => ({ productId: i.id, qty: i.qty }));
    const add = (path: string, body: object, once = true) => (entry ? patch('/branch/entries/' + entry.id, body) : post(path, once ? { ...body, clientId: clientId.current } : body));
    try {
      let r: any, msg = '';
      if (sale) { r = await add('/branch/counter-sales', { customerId: c?.id ?? (entry ? null : undefined), items: lines, cash: cashNum, ...(fk === 'refill' ? { bill: charged } : {}) }); msg = `PKR ${fmt(dueBill)} ${F.label.toLowerCase()}${c ? ' for ' + c.name : ''}.`; }
      else if (fk === 'payment') { r = await add('/branch/payments', { customerId: c!.id, amount: cashNum }); msg = `PKR ${fmt(cashNum)} collected from ${c!.name}.`; }
      else if (fk === 'expense') { r = await add('/branch/expenses', { amount: cashNum, category: cat, note: note.trim() }); msg = `Expense PKR ${fmt(cashNum)} recorded.`; }
      else if (fk === 'rent') { r = await add('/branch/rentals', { customerId: c!.id, qty: bottles, cash: cashNum }, false); msg = `${bottles} × 19L rented to ${c!.name}, cash received PKR ${fmt(cashNum)}.`; }
      else if (fk === 'give') { r = await add('/branch/refunds', { customerId: c!.id, amount: cashNum }); msg = `PKR ${fmt(cashNum)} given to ${c!.name}.`; }
      else { r = await add('/branch/rental-returns', { customerId: c!.id, qty: bottles, cash: cashNum }); msg = `${bottles} × 19L received back from ${c!.name}${cashNum ? `, PKR ${fmt(cashNum)} given (${r.refundRef})` : ''}. Sent to the owner or admin to approve; the customer’s bottles and deposit change once approved.`; }
      // the first try did reach the server: say so, because what he typed since then was not saved
      ui.toast(r.duplicate ? `${r.ref} was already saved. Check it in Today's entries.` : r.ref + (entry ? ' edited: ' : ' posted: ') + msg);
      refresh();
      nav('/', { replace: true });
    } catch (e) {
      const unsure = fk === 'rent' && e instanceof ApiError && (e.status === 0 || e.status >= 500); // a rental can't be sent twice safely
      setErr(errText(e) + (unsure ? " Look in Today's entries first: it may already be saved." : '')); setBusy(false); refresh();
    }
  };

  const after = fk === 'expense' ? `Paid from your cash. You hold PKR ${fmt(inHand)}.`
    : fk === 'rent' ? (c && bottles && cashNum < rentMost ? `PKR ${fmt(rentMost - cashNum)} bottle deposit stays due from the customer.` : 'Collected into your cash.')
    : fk === 'give' ? (!c ? 'Paid from your cash.' : walletGive ? `Paid from your cash. Wallet after: PKR ${fmt(Math.max(0, walletGive - cashNum))}.` : c.returnsWaiting ? 'Nothing to give yet: the deposit is refundable once the owner or admin approves the return.' : 'Nothing to give: the wallet is PKR 0.')
    : fk === 'return' ? (!c ? 'Paid from your cash.' : refundable ? `Paid from your cash. PKR ${fmt(Math.max(0, refundable - cashNum))} stays refundable.` : 'Nothing to give yet: the deposit is refundable once the owner or admin approves the return.')
    : c ? (sameCust ? 'The customer’s balance is worked out again when you save.' : balanceAfter(c, dueBill, cashNum))
    : fk === 'payment' ? 'Balance after: PKR 0' : dueBill === 0 ? 'Add the bottles or litres first.' : cashNum < dueBill ? 'Walk-in sales are cash only.' : 'Change to give: PKR ' + fmt(cashNum - dueBill);
  const label = entry ? 'Save changes' : fk === 'payment' ? `Post payment · PKR ${fmt(cashNum)}` : fk === 'expense' ? `Post expense · PKR ${fmt(cashNum)}` : fk === 'rent' ? `Rent out bottle · cash PKR ${fmt(cashNum)}`
    : fk === 'return' ? `Receive bottle back · ${bottles} × 19L` : fk === 'give' ? `Give cash · PKR ${fmt(cashNum)}` : `Post ${F.label.toLowerCase()} · PKR ${fmt(dueBill)}`;
  const back = () => nav('/', { replace: true });

  return (
    <>
      <LoadErr error={homeErr} />
      {home?.closed && <Locked />}
      <div className="form-head">
        <button onClick={back} aria-label="Back to tiles"><Svg d="M15 18l-6-6 6-6" size={20} w={2} /></button>
        <span className="form-ic" style={{ background: F.bg, color: F.fg }}><Svg d={F.icon} /></span>
        <span className="h19">{F.label}</span>
      </div>
      {entry && <div className="editing">Editing {entry.ref} · {time12(entry.createdAt)} · change it and press Save changes</div>}
      {F.cust !== 'none' && <CustomerBox required={F.cust === 'required'} who={who} customer={c} error={cq.error} onPick={pick} onType={setTyped} />}

      {fk === 'payment' && c && !sameCust && (
        <section className="card items">
          <Line label={bal < 0 ? 'Water bill (advance held)' : 'Water bill'} value={bal < 0 ? `−${fmt(-bal)}` : fmt(bal)} />
          <Line label={refundable ? 'Bottle deposit (refundable)' : 'Bottle deposit due'} value={refundable ? `−${fmt(refundable)}` : fmt(depDue)} />
          <div className="total"><span>Total payable</span><strong>PKR {fmt(payable)}</strong></div>
        </section>
      )}
      {fk === 'give' && c && (
        <section className="card items">
          {c.returnsWaiting > 0 && <Line label="Bottles waiting for approval" value={`${c.returnsWaiting} × 19L`} />}
          <Line label={advance ? 'Water advance' : 'Water bill'} value={advance ? `PKR ${fmt(advance)}` : `PKR ${fmt(water)}`} />
          <Line label={refundable ? 'Bottle deposit (refundable)' : 'Bottle deposit due'} value={refundable ? `PKR ${fmt(refundable)}` : `PKR ${fmt(depDue)}`} />
          <div className="total"><span>Wallet to give back</span><strong>PKR {fmt(walletGive)}</strong></div>
          {walletGive > 0 && <Choice kind="cat" options={[['all', `Give all ${fmt(walletGive)}`]]} value={cashNum === walletGive ? 'all' : ''} onPick={() => change(() => setCash(String(walletGive)))} />}
        </section>
      )}

      {(sale || isDep) && (
        <section className="card items">
          {items.map((i) => (
            <div className="item" key={i.id}>
              <div className="col2"><span className="t14b">{i.name}</span><span className="s12">{i.price == null ? 'No price set' : 'PKR ' + fmt(i.price)}{i.id === 'OPEN' && i.price != null ? ' per litre · type the litres' : ''}{i.stock != null ? ` · ${i.stock} in stock` : ''}</span></div>
              {i.id === 'OPEN'
                ? <label className="litres"><input type="number" inputMode="numeric" min={0} placeholder="0" disabled={i.price == null} value={i.qty || ''} onChange={(e) => setOpen(toNum(digits(e.target.value)))} aria-label="Litres of open water" />litres</label>
                : <Stepper name={i.name} qty={i.qty} disabled={i.price == null} step={(d) => step(i.id, d)} />}
            </div>
          ))}
          {isDep && <div className="item"><div className="col2"><span className="t14b">19L bottles</span><span className="s12">{c ? `Deposit PKR ${fmt(c.depositRate)} each` : 'Deposit as per the customer’s prices'}</span></div><Stepper name="19L bottles" qty={bottles} step={(d) => step(DEP, d)} /></div>}
          <div className="total"><span>{fk === 'rent' ? 'Bottle deposit' : fk === 'return' ? 'Deposit value of bottles (refundable after approval)' : 'Total'}</span><strong>PKR {fmt(total)}</strong></div>
          {flex && (
            <>
              <label className="charge">Charge (PKR)<input type="text" inputMode="numeric" value={chargedStr !== '' ? chargedStr : String(total)} onFocus={(e) => e.target.select()} onChange={(e) => change(() => setChargedStr(digits(e.target.value)))} /></label>
              <span className="charge-hint">Open litres can be charged PKR 10 more or less, from PKR {fmt(minBill)} to PKR {fmt(maxBill)}.</span>
            </>
          )}
        </section>
      )}

      {fk === 'expense' && (
        <section className="card pad12">
          <span className="lab12">Category</span>
          <Choice kind="cat" options={cats.map((x) => [x.code, x.name])} value={cat} onPick={(v) => change(() => setCat(v))} />
          <label className="field g4">What was it for<input type="text" className="in h44" value={note} onChange={(e) => change(() => setNote(e.target.value))} placeholder="e.g. Generator diesel" /></label>
        </section>
      )}

      {F.cash && (
        <section className="card pad12 cash-card">
          {fk === 'refill' && (
            <label className="cash-check">
              <input type="checkbox" checked={fullCash} onChange={(e) => setFull(e.target.checked)} />
              Full cash received
            </label>
          )}
          {(fk !== 'refill' || !fullCash) && (
            <label className="cash-in">{fk === 'expense' ? 'Amount paid (PKR)' : givesCash ? 'Cash given (PKR)' : fk === 'refill' ? 'Amount (PKR)' : 'Cash received (PKR)'}<input type="text" inputMode="numeric" value={cash} placeholder={fk === 'payment' || fk === 'refill' ? '' : String(cashNum)} onFocus={(e) => e.target.select()} onChange={(e) => change(() => setCash(digits(e.target.value)))} /></label>
          )}
          <span className="after">{after}</span>
        </section>
      )}
      {block && !(block === 'Pick the customer first.') && <div role="alert" className="block">{block}</div>}
      <Err>{err}</Err>
      <div className="two-btns"><button className="btn-cancel" onClick={back}>Cancel</button><button className="btn-post" onClick={save} disabled={!canPost}>{label}</button></div>
    </>
  );
}

/** Cash pays the water bill first, then any deposit due, and the rest is an advance: the same split as the API. */
function balanceAfter(c: Customer, total: number, cash: number) {
  const due = c.waterBalance + total, water = Math.min(cash, Math.max(0, due)), deposit = Math.min(cash - water, Math.max(0, c.depositDue));
  return `Balance after: PKR ${money(due - (cash - deposit))}${deposit ? ` · PKR ${fmt(deposit)} goes to the deposit due` : ''}`;
}

const Line = ({ label, value }: { label: string; value: string }) => <div className="item"><span className="s13">{label}</span><strong className="t14b nowrap">{value}</strong></div>;

const Stepper = ({ name, qty, step, disabled }: { name: string; qty: number; step: (d: number) => void; disabled?: boolean }) => (
  <div className="stepper"><button onClick={() => step(-1)} disabled={disabled} aria-label={'Less ' + name}>−</button><span>{qty}</span><button onClick={() => step(1)} disabled={disabled} aria-label={'More ' + name}>+</button></div>
);
