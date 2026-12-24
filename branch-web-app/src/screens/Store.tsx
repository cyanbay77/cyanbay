import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { fmt } from '../format';
import { LoadErr } from '../ui';

interface Item { id: string; name: string; photoUrl: string | null; pay: 'both' | 'cash' | 'points'; cashPrice: number; points: number }
interface Order { id: string; ref: string; item: string; pay: string; cash: number; points: number; customer: string }
const price = (p: Item) => (p.pay === 'points' ? `${p.points} points only` : p.pay === 'cash' ? `PKR ${fmt(p.cashPrice)} only (cash)` : `PKR ${fmt(p.cashPrice)} or ${p.points} points`);

/** The item's photo, or a placeholder when there is none or it cannot be loaded. */
function Photo({ src, name }: { src: string | null; name: string }) {
  const [bad, setBad] = useState<string>();
  if (src && src !== bad) return <img src={src} alt={name} onError={() => setBad(src)} />;
  return <div className="nophoto"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0E6E7C" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="M21 15l-5-5L5 21" /></svg></div>;
}

export default function Store() {
  const { data: d, error } = useQuery({ queryKey: ['branch', 'store'], queryFn: () => api<{ items: Item[]; orders: Order[] }>('/branch/store') });
  return (
    <>
      <span className="s13">Store items customers can order in the app. Prices are set by the owner.</span>
      <LoadErr error={error} />
      {d?.items.map((p) => (
        <article className="shop" key={p.id}>
          <Photo src={p.photoUrl} name={p.name} />
          <div><span className="t14b">{p.name}</span><span className="s13">{price(p)}</span></div>
        </article>
      ))}
      <span className="orders-h">Orders waiting for delivery ({d?.orders.length ?? 0})</span>
      {d?.orders.map((o) => <article className="order" key={o.id}><span className="t14b">{o.customer}</span><span>{o.ref} · {o.item} · {o.pay === 'points' ? `${o.points} points` : `PKR ${fmt(o.cash)}`}</span></article>)}
    </>
  );
}
