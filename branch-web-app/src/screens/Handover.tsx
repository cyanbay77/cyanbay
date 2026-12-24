import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, errText, post } from '../api';
import { useAuth } from '../auth';
import { newId, useHome, useRefresh } from '../data';
import { dateLabel, digits, fmt, time12, toNum } from '../format';
import { Choice, Err, LoadErr, useUi } from '../ui';

interface Parties {
  cash: { id: string; name: string; role: 'OWNER' | 'ADMIN' | 'BRANCH_REP'; branch: string | null }[]; accounts: { id: 'jazz' | 'bank'; name: string }[];
  stock: { holder: string; name: string; person: string | null; master: boolean }[];
}
interface Row { id: string; ref: string; kind: 'CASH' | 'STOCK'; what: string; toAccount: string | null; tid: string | null; from: string; to: string; mine: boolean; status: string; reason: string | null; createdAt: string; ageHours: number; overdue: boolean; canAccept: boolean; canCancel: boolean }
/** `v` is what is sent to the API, `who` the short name used in sentences. */
interface Opt { v: string; label: string; who: string; account?: boolean }
interface Group { label: string; items: Opt[] }

const STATUS: Record<string, [string, string, string]> = { OPEN: ['In transit', '#7A3E06', '#FFF4E5'], ACCEPTED: ['Accepted', '#1C5E33', '#E8F6EC'], REJECTED: ['Rejected', '#8A1C1C', '#FDECEC'], CANCELLED: ['Cancelled', '#8A1C1C', '#FDECEC'] };

function groupsOf(p: Parties | undefined, kind: string): Group[] {
  if (!p) return [];
  const people = (role: string): Opt[] => p.cash.filter((x) => x.role === role).map((x) => ({ v: x.id, label: x.name + (x.branch ? ' · ' + x.branch : ''), who: x.name }));
  const place = (x: Parties['stock'][number], tail: string): Opt => ({ v: x.holder, label: `${x.person ?? 'No rep'} · ${tail}`, who: x.person ?? x.name });
  const all: Group[] = kind === 'cash'
    ? [{ label: 'Owner', items: people('OWNER') }, { label: 'Admin', items: people('ADMIN') }, { label: 'Branch reps', items: people('BRANCH_REP') }, { label: 'Accounts', items: p.accounts.map((x) => ({ v: x.id, label: x.name, who: x.name, account: true })) }]
    : [{ label: 'Owner', items: p.stock.filter((x) => x.master).map((x) => place(x, x.name)) }, { label: 'Branch reps', items: p.stock.filter((x) => !x.master && x.holder !== 'ADM').map((x) => place(x, x.name)) }, { label: 'Admin', items: p.stock.filter((x) => x.holder === 'ADM').map((x) => place(x, 'admin and riders')) }];
  return all.filter((g) => g.items.length);
}

export default function Handover() {
  const nav = useNavigate(), ui = useUi(), refresh = useRefresh();
  const { me } = useAuth();
  const { data: h } = useHome();
  const parties = useQuery({ queryKey: ['handover-parties'], queryFn: () => api<Parties>('/handovers/parties') });
  const list = useQuery({ queryKey: ['branch', 'handovers'], queryFn: () => api<Row[]>('/handovers'), refetchInterval: 30_000 });

  const [kind, setKind] = useState<'cash' | 'stock'>('cash');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<'from' | 'to' | null>(null);
  const [amount, setAmount] = useState('');
  const [tid, setTid] = useState('');
  const [note, setNote] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newId());

  const cash = kind === 'cash', free = Math.max(0, h?.cash.inHand ?? 0);
  const mine: Opt = { v: 'me', label: `${me!.name} · ${me!.branch?.name}${cash ? ` · PKR ${fmt(h?.cash.inHand)}` : ''}`, who: me!.name };
  const groups = groupsOf(parties.data, kind), target = groups.flatMap((g) => g.items).find((i) => i.v === to);
  const stock = (h?.products ?? []).filter((p) => p.stock != null);
  const clear = () => { setTo(''); setAmount(''); setTid(''); setNote(''); setQty({}); setErr(''); clientId.current = newId(); };
  const hint = target && `It leaves ${mine.who}${cash ? '’s cash' : '’s stock'} now and stays in transit until ${target.account ? 'the accountant or owner confirms it arrived' : target.who + ' accepts it'}. It can be cancelled until then.`;

  const send = async () => {
    if (busy) return;
    const amt = toNum(amount), items = stock.map((p) => ({ productId: p.id, qty: toNum(qty[p.id] ?? '') })).filter((i) => i.qty);
    const over = stock.find((p) => toNum(qty[p.id] ?? '') > Math.max(0, p.stock!));
    const wrong = !target ? 'Select who receives.' : cash ? (!amt ? 'Enter an amount above 0.' : amt > free ? `Only PKR ${fmt(free)} is free to hand over.` : target.account && tid.trim().length < 3 ? (to === 'bank' ? 'Enter the bank deposit reference.' : 'Enter the JazzCash transaction ID (TID).') : '')
      : !items.length ? 'Enter the quantity of at least one item.' : over ? `Only ${Math.max(0, over.stock!)} × ${over.name} free to hand over.` : '';
    if (wrong) return setErr(wrong);
    setBusy(true); setErr('');
    try {
      const r = await post('/handovers', { kind: cash ? 'CASH' : 'STOCK', note: note.trim() || undefined, clientId: clientId.current, ...(cash ? { amount: amt, ...(target!.account ? { toAccount: to, tid: tid.trim() } : { toUserId: to }) } : { toHolder: to, items }) });
      const what = cash ? 'PKR ' + fmt(r.amount) : items.map((i) => `${i.qty} × ${stock.find((p) => p.id === i.productId)!.name}`).join(', ');
      ui.toast(`${r.ref}: ${what} from ${mine.who} to ${target!.who}, in transit until accepted.`);
      clear();
    } catch (e) { setErr(errText(e)); }
    setBusy(false); refresh();
  };

  const settle = async (x: Row, action: string, body: object, done: string) => { try { await post(`/handovers/${x.id}/${action}`, body); ui.toast(`${x.ref} ${done}`); } catch (e) { ui.toast(errText(e)); } refresh(); };
  const cancel = (x: Row) => ui.ask({ title: 'Cancel this handover?', text: `${x.ref}. The cash or stock stays with you.`, ok: 'Cancel handover', run: () => settle(x, 'cancel', {}, `cancelled. The ${x.kind === 'CASH' ? 'cash' : 'stock'} is back with you.`) });
  const reject = (x: Row) => ui.ask({ title: 'Reject this handover?', text: `${x.ref} · ${x.what}. It stays with ${x.from}.`, reason: 'Reason (a few words)', ok: 'Reject handover', run: (reason) => settle(x, 'reject', { reason }, 'rejected.') });

  return (
    <>
      <section className="card ho">
        <Choice kind="outline" options={[['cash', 'Cash'], ['stock', 'Inventory']]} value={kind} onPick={(v) => { setKind(v); clear(); setOpen(null); }} />
        <Drop label="From" groups={[{ label: 'Branch reps', items: [mine] }]} value="me" text={mine.label} open={open === 'from'} onOpen={(o) => setOpen(o ? 'from' : null)} onPick={() => {}} />
        <Drop label="To" groups={groups} value={to} text={target?.label ?? 'Select who receives'} open={open === 'to'} onOpen={(o) => setOpen(o ? 'to' : null)} onPick={(v) => { setTo(v); setErr(''); }} />
        <LoadErr error={parties.error} />
        {cash && <label className="field g6">Amount (PKR) · PKR {fmt(free)} free<input type="number" inputMode="numeric" min={0} className="in h48 r12" value={amount} onChange={(e) => { setAmount(digits(e.target.value)); setErr(''); }} /></label>}
        {cash && target?.account && (
          <>
            <span className="hint">Deposit the cash into the account first, then record it here with the reference. It stays in transit until the accountant confirms it.</span>
            <label className="field g6">{to === 'bank' ? 'Bank deposit reference' : 'JazzCash transaction ID (TID)'}<input type="text" className="in h48 r12" value={tid} onChange={(e) => { setTid(e.target.value); setErr(''); }} /></label>
          </>
        )}
        {!cash && stock.map((p) => <label className="field g6" key={p.id}>{p.name} · {Math.max(0, p.stock!)} free<input type="number" inputMode="numeric" min={0} className="in h48 r12" value={qty[p.id] ?? ''} onChange={(e) => { setQty({ ...qty, [p.id]: digits(e.target.value) }); setErr(''); }} /></label>)}
        <label className="field g6">Note (optional)<input type="text" className="in h44 r12" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {hint && <span className="hint">{hint}</span>}
        <Err>{err}</Err>
        <div className="two-btns"><button className="btn-cancel" onClick={() => nav('/')}>Cancel</button><button className="btn-post" onClick={send} disabled={busy}>Post handover</button></div>
      </section>
      <LoadErr error={list.error} />
      {(list.data ?? []).slice(0, 20).map((x) => {
        const [status, color, bg] = STATUS[x.status];
        return (
          <article className="row p12 mid" key={x.id}>
            <div className="col2">
              <span className="ho-id">{x.ref}</span>
              <span className="t14b">{x.what}{x.kind === 'STOCK' ? '' : x.toAccount ? ` by ${x.toAccount === 'bank' ? 'bank' : 'JazzCash'}${x.tid ? ' · ' + x.tid : ''}` : ' cash'}</span>
              <span className="s12">{x.canAccept || !x.mine ? 'From ' + x.from : 'To ' + x.to} · {dateLabel(x.createdAt)} {time12(x.createdAt)}</span>
              {x.reason && <span className="s12">{x.reason}</span>}
              {x.overdue && <span className="overdue">Overdue · waiting {Math.floor(x.ageHours)} h</span>}
            </div>
            <div className="ho-right">
              <span className="pill" style={{ color, background: bg }}>{status}</span>
              {x.canCancel && <button className="sm red" onClick={() => cancel(x)}>Cancel</button>}
              {x.canAccept && <div className="ho-btns"><button className="sm red" onClick={() => reject(x)}>Reject</button><button className="sm green" onClick={() => settle(x, 'accept', {}, 'accepted.')}>Accept</button></div>}
            </div>
          </article>
        );
      })}
    </>
  );
}

function Drop({ label, groups, value, text, open, onOpen, onPick }: { label: string; groups: Group[]; value: string; text: string; open: boolean; onOpen: (o: boolean) => void; onPick: (v: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const set = useRef(onOpen);
  set.current = onOpen;
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) set.current(false); };
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <div className="drop" ref={box} onKeyDown={(e) => { if (e.key === 'Escape') onOpen(false); }}>
      <span className="lab13">{label}</span>
      <button className="drop-btn" aria-label={`${label}: ${text}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => onOpen(!open)}><span>{text}</span><span aria-hidden="true" className="caret">▾</span></button>
      {open && (
        <div role="listbox" className="drop-list">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className="drop-group">{g.label}</div>
              {g.items.map((i) => <button key={i.v} role="option" aria-selected={i.v === value} onClick={() => { onOpen(false); onPick(i.v); }}>{i.label}</button>)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
