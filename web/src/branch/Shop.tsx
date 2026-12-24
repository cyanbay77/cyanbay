import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateLabel, pkr } from '../format';
import { num } from './data';
import { Icon, Main } from './kit';

/** The item's photo, or the shop icon when there is none or it cannot be loaded. */
function Photo({ src }: { src?: string | null }) {
  const [bad, setBad] = useState<string>();
  return <span className="cbb-photo">{src && src !== bad ? <img src={src} alt="" onError={() => setBad(src)} /> : <Icon name="store" size={22} stroke={1.7} />}</span>;
}

/** What customers can order in their app, and the orders still to be delivered. The rep tells customers; the riders deliver. */
export default function Shop() {
  const { data: d, error } = useQuery({ queryKey: ['branch', 'store'], queryFn: () => api('/branch/store') });
  const price = (i: any) => [i.pay !== 'points' && i.cashPrice != null && pkr(i.cashPrice), i.pay !== 'cash' && i.points != null && `${num(i.points)} points`].filter(Boolean).join(' or ');
  return (
    <Main>
      <h1 className="cbb-title">Store</h1>
      {error && <div className="cbb-note bad" role="alert">{(error as Error).message}</div>}
      <section className="cbb-card flush"><h2 className="cbb-card-title">Items for customers</h2>
        {d?.items.map((i: any) => <div className="cbb-row" key={i.id}><Photo src={i.photoUrl} /><div className="cbb-stack grow"><b>{i.name}</b>{i.description && <span className="cbb-sub">{i.description}</span>}</div><b className="cbb-price">{price(i)}</b></div>)}
        {d && !d.items.length && <div className="cbb-row"><span className="cbb-sub">No items in the store yet.</span></div>}
      </section>
      <section className="cbb-card flush"><h2 className="cbb-card-title">Orders waiting for delivery{d?.orders.length ? ` (${d.orders.length})` : ''}</h2>
        {d?.orders.map((o: any) => <div className="cbb-row" key={o.id}><div className="cbb-stack grow"><b>{o.item}</b><span className="cbb-sub">{o.customer} · {o.number}{o.area ? ' · ' + o.area : ''}</span><span className="cbb-sub">{o.ref} · {dateLabel(o.orderedOn)}</span></div><b className="cbb-price">{o.pay === 'points' ? `${num(o.points)} points` : pkr(o.cash)}</b></div>)}
        {d && !d.orders.length && <div className="cbb-row"><span className="cbb-sub">No orders are waiting.</span></div>}
      </section>
      <span className="cbb-help">Customers order in the Cyan Bay app. The rider delivers with the next water delivery.</span>
    </Main>
  );
}
