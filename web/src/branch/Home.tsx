import { useNavigate } from 'react-router-dom';
import { pkr } from '../format';
import { useHome } from './data';
import { Icon, IconName, LockNote, Main } from './kit';
import { Blocked, useLocationShare } from './Location';

const TILES: [string, string, string, IconName][] = [
  ['/refill', 'Water refill', '19L, 13L or open water', 'drop'],
  ['/sell', 'Sell bottles', 'Bottles and caps', 'cart'],
  ['/payment', 'Collect cash', 'From a customer', 'wallet'],
  ['/rent', 'Rent out bottle', '19L bottles, with deposit', 'bottle'],
  ['/return', 'Receive bottle back', 'Rented bottles', 'back2'],
  ['/expense', 'Expense', 'Paid from your cash', 'out'],
];

/** What the rep holds and sold today, what needs his attention, and the six things he records. */
export default function Home() {
  const nav = useNavigate();
  const { data: h, error } = useHome();
  const { state } = useLocationShare();
  const stock = (h?.products ?? []).filter((p) => p.stock != null);
  return (
    <>
      <div className="cbb-stats">
        <div><span>Cash with me</span><b>{h ? pkr(h.cash.inHand) : '…'}</b></div>
        <div><span>Sales today</span><b>{h ? pkr(h.salesToday) : '…'}</b></div>
        <div><span>In transit</span><b>{h ? pkr(h.cash.inTransit) : '…'}</b></div>
      </div>
      <Main>
        {error && <div className="cbb-note bad" role="alert">{(error as Error).message}</div>}
        {h?.closed && <LockNote />}
        {state === 'blocked' && <Blocked />}
        {!!h?.toAccept && <button className="cbb-waiting" onClick={() => nav('/handover')}><span className="cbb-stack grow"><b>{h.toAccept} handover{h.toAccept > 1 ? 's' : ''} for you</b><span className="cbb-sub">Count it, then accept or reject</span></span><Icon name="next" size={18} /></button>}
        <div className="cbb-tiles">{TILES.map(([to, name, sub, icon]) => <button key={to} onClick={() => nav(to)}><span className="cbb-disc"><Icon name={icon} size={22} stroke={1.8} /></span><b>{name}</b><span className="cbb-sub">{sub}</span></button>)}</div>
        {stock.length > 0 && <section className="cbb-card flush"><h2 className="cbb-card-title">Stock at the branch</h2>{stock.map((p) => <div className="cbb-kv" key={p.id}><span>{p.name}</span><b style={{ color: p.stock ? undefined : 'var(--red)' }}>{p.stock}</b></div>)}</section>}
      </Main>
    </>
  );
}
