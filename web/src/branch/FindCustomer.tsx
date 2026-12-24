import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { depositText, waterText } from '../format';
import { phoneText, useCustomer } from './data';
import { Icon } from './kit';

const owes = (b: number) => (b > 0 ? 'var(--red)' : b < 0 ? 'var(--green)' : undefined);

/** Scan the customer's QR or search by name, number or mobile; then the picked customer with balances. */
export function FindCustomer({ number, onPick }: { number: string | null; onPick: (n: string | null) => void }) {
  const [q, setQ] = useState('');
  const [scan, setScan] = useState(false);
  const c = useCustomer(number);
  const text = q.trim();
  const { data, isFetching } = useQuery({ queryKey: ['branch', 'search', text], queryFn: () => api('/customers', { query: { q: text, take: 15 } }), enabled: !number && text.length >= 2 });
  const hits = text.length >= 2 ? (data?.rows ?? []).filter((r: any) => r.status !== 'PENDING' && r.status !== 'REJECTED') : [];
  const pick = (n: string) => { setQ(''); setScan(false); onPick(n); };

  if (number) {
    const d = c.data;
    return (
      <section className="cbb-cust">
        <div className="cbb-between"><div className="cbb-stack"><b>{d ? d.name : number}</b><span className="cbb-sub">{d ? `${d.number} · ${phoneText(d.phone)}` : c.error ? (c.error as Error).message : 'Loading…'}</span></div><button className="cbb-small" onClick={() => onPick(null)}>Change</button></div>
        {d && <div className="cbb-facts">
          <div className="cbb-stack"><span className="cbb-sub">Water bill</span><strong style={{ color: owes(d.waterBalance) }}>{waterText(d.waterBalance)}</strong></div>
          <div className="cbb-stack"><span className="cbb-sub">Bottles</span><strong>{d.bottles} × 19L</strong></div>
          <div className="cbb-stack"><span className="cbb-sub">Deposit</span><strong>{depositText(d.depositDue)}</strong></div>
        </div>}
        {d?.blocked && <span className="cbb-msg" style={{ color: 'var(--red)' }}>{d.blocked}</span>}
        {d && d.returnsWaiting > 0 && <span className="cbb-sub">{d.returnsWaiting} × 19L returned and waiting for approval.</span>}
      </section>
    );
  }
  return (
    <>
      <section className="cbb-card">
        <button className="cbb-btn" onClick={() => setScan(true)}><Icon name="qr" />Scan customer QR</button>
        <label className="cbb-field">Or search<input className="cbb-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, CB number or mobile" /></label>
        {hits.length > 0
          ? <div className="cbb-hits">{hits.map((h: any) => <button key={h.id} onClick={() => pick(h.number)}><span className="cbb-stack grow"><b>{h.name}</b><span className="cbb-sub">{h.number} · {phoneText(h.phone)}</span></span><em style={{ color: owes(h.balance) ?? 'var(--muted)' }}>{waterText(h.balance)}</em></button>)}</div>
          : <span className="cbb-help">{text.length < 2 ? 'Type at least 2 letters.' : isFetching ? 'Searching…' : 'No customer found.'}</span>}
      </section>
      {scan && <Scanner onCode={pick} onClose={() => setScan(false)} />}
    </>
  );
}

/** Reads the customer number from the QR with the phone's camera. Uses the browser's own QR reader, so there is nothing to install. */
function Scanner({ onCode, onClose }: { onCode: (n: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const done = useRef(onCode);
  done.current = onCode;
  useEffect(() => {
    let stop = false, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>;
    (async () => {
      const Detector = (window as any).BarcodeDetector;
      if (!navigator.mediaDevices?.getUserMedia) { setProblem('The camera only works when the app is opened on a secure (https) address. Search for the customer instead.'); return; }
      if (!Detector) { setProblem("This browser can't read QR codes. Use Chrome on Android, or search for the customer instead."); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current!.srcObject = stream;
        await video.current!.play();
        const detector = new Detector({ formats: ['qr_code'] });
        const look = async () => {
          if (stop) return;
          const codes = await detector.detect(video.current).catch(() => []);
          const hit = codes.map((c: any) => String(c.rawValue).trim().toUpperCase()).find((v: string) => /^CB-\d{6}$/.test(v));
          if (stop) return;
          if (hit) done.current(hit); else timer = setTimeout(look, 200);
        };
        look();
      } catch { if (!stop) setProblem('The camera is blocked. Allow it for this site in the browser, or search for the customer instead.'); }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div className="cbb-scan" role="dialog" aria-modal="true" aria-label="Scan customer QR">
      <div className="cbb-scan-top"><button className="cbb-round" aria-label="Back" onClick={onClose}><Icon name="back" stroke={2.2} /></button><span className="cbb-head-title">Scan customer QR</span></div>
      <div className="cbb-scan-mid">
        <div className="cbb-scan-box"><video ref={video} muted playsInline /><svg width="260" height="260" viewBox="0 0 260 260" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" aria-hidden="true"><path d="M3 60V30Q3 3 30 3h30M200 3h30q27 0 27 27v30M257 200v30q0 27-27 27h-30M60 257H30q-27 0-27-27v-30" /><path d="M36 130h188" strokeWidth="2" /></svg></div>
        <p role={problem ? 'alert' : undefined}>{problem ?? "Point the camera at the QR code in the customer's app or on their card."}</p>
      </div>
      <button className="cbb-btn" onClick={onClose}>Search by name or number</button>
    </div>
  );
}
