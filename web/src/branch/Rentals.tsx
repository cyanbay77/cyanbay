import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../api';
import { pkr } from '../format';
import { useCustomer, useHome, useRefresh } from './data';
import { FindCustomer } from './FindCustomer';
import { Bar, Icon, LockNote, Main, NumInput, Pushed, Stepper, useUi } from './kit';

/** Rent out 19L bottles with deposit, or receive rented bottles back (sent for approval). */
export default function Rentals({ mode }: { mode: 'out' | 'back' }) {
  const ui = useUi();
  const nav = useNavigate();
  const refresh = useRefresh();
  const closed = !!useHome().data?.closed;
  const [cust, setCust] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [cash, setCash] = useState<number | '' | null>(null); // null = the full deposit
  const c = useCustomer(cust).data;
  const out = mode === 'out';
  const rate = c?.depositRate ?? 0;
  const need = qty * rate, dep = cash === null ? need : cash;
  const pick = (n: string | null) => { setCust(n); setQty(1); setCash(null); };
  const setBottles = (v: number) => { setQty(v); setCash(null); };

  const run = async (f: () => Promise<string>) => { try { ui.toast(await f()); refresh(); nav('/'); } catch (e) { ui.fail(e); } };
  const rent = () => ui.ask({ title: 'Rent out bottles?', lines: [['Customer', c.name], ['Bottles', `${qty} × 19L`], ['Deposit received', pkr(dep || 0)]] },
    () => run(async () => { const r = await post('/branch/rentals', { customerId: c.id, qty, cash: dep || 0 }); return `${r.ref} saved · ${qty} × 19L rented out`; }));
  const receive = () => ui.ask({ title: 'Record bottles back?', lines: [['Customer', c.name], ['Bottles', `${qty} × 19L`]] },
    () => run(async () => { await post('/branch/rental-returns', { customerId: c.id, qty }); return `${qty} × 19L received. Sent to the owner or admin to approve.`; }));

  const has = c ? c.bottles - c.returnsWaiting : 0, none = !out && c && has < 1;
  return (
    <Pushed title={out ? 'Rent out bottles' : 'Receive bottles back'} back="/">
      <Main>
        {closed && <LockNote />}
        <FindCustomer number={cust} onPick={pick} />
        {none && <div className="cbb-note">This customer has no 19L bottles to return.</div>}
        {c && !none && <section className="cbb-card rows">
          <div className="cbb-item"><span className="cbb-disc"><Icon name="bottle" size={24} stroke={1.7} /></span><div className="cbb-stack grow"><b>19L bottles</b><span className="cbb-sub">{out ? `${pkr(rate)} deposit each` : `Up to ${has} with customer`}</span></div><Stepper name="bottle" value={qty} min={1} max={out ? 999 : has} onChange={setBottles} /></div>
          {out && <div className="cbb-under"><label className="cbb-inline">Deposit received<NumInput value={dep} onChange={setCash} /></label>
            <span className="cbb-after">{(dep || 0) < need ? `${pkr(need - (dep || 0))} less than the full deposit.` : (dep || 0) > need ? `${pkr((dep || 0) - need)} more than the full deposit.` : `Full deposit for ${qty} ${qty > 1 ? 'bottles' : 'bottle'}.`}</span></div>}
        </section>}
        {c && !none && !out && <div className="cbb-note">The owner or admin approves the return first. The customer's bottles and deposit change after that.</div>}
      </Main>
      {c && !none && (out
        ? <Bar label={`Deposit for ${qty} × 19L`} value={pkr(need)} action="Save rental" disabled={closed || c.status === 'DEACTIVATED'} onClick={rent} />
        : <Bar label="Coming back" value={`${qty} × 19L`} action="Send for approval" disabled={closed} onClick={receive} />)}
    </Pushed>
  );
}
