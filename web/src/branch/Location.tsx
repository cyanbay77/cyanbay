import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../api';
import { Icon, Main, Pushed } from './kit';

type State = 'checking' | 'ask' | 'on' | 'blocked' | 'unavailable';
const Ctx = createContext<{ state: State; share: () => void }>(null as any);
export const useLocationShare = () => useContext(Ctx);

const SEND_EVERY = 60_000;
/** Metres between two points, close enough for a branch. */
const metres = (a: GeolocationCoordinates, b: GeolocationCoordinates) => Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180)) * 111_320;

/**
 * Shares the rep's location with the owner and admin while he is signed in. If he blocks it, nothing can be recorded until he allows it.
 * Browsers only give the location on a secure (https) address; without one, or without a signal, it is "not available" and work goes on.
 */
export function LocationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>('checking');
  const watch = useRef<number | null>(null);
  const sent = useRef<{ at: number; coords: GeolocationCoordinates } | null>(null);
  const report = (status: string, c?: GeolocationCoordinates) => post('/branch/location', { status, ...(c ? { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy } : {}) });

  const stop = () => { if (watch.current != null) navigator.geolocation.clearWatch(watch.current); watch.current = null; };
  const share = () => {
    stop();
    watch.current = navigator.geolocation.watchPosition(async (p) => {
      const last = sent.current;
      if (last && Date.now() - last.at < SEND_EVERY && metres(last.coords, p.coords) < 50) return;
      sent.current = { at: Date.now(), coords: p.coords };
      try { await report('ON', p.coords); setState('on'); } catch { sent.current = null; }
    }, (e) => {
      sent.current = null;
      if (e.code === e.PERMISSION_DENIED) { stop(); setState('blocked'); report('BLOCKED').catch(() => {}); }
      else { setState((s) => (s === 'on' ? s : 'unavailable')); report('UNAVAILABLE').catch(() => {}); }
    }, { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 });
  };

  useEffect(() => {
    if (!window.isSecureContext || !navigator.geolocation) { setState('unavailable'); report('UNAVAILABLE').catch(() => {}); return; }
    let off = false, perm: PermissionStatus | undefined;
    (async () => {
      try {
        perm = await navigator.permissions.query({ name: 'geolocation' });
        if (off) return;
        const look = () => { if (perm!.state === 'prompt') setState('ask'); else share(); };
        perm.onchange = () => { if (perm!.state !== 'prompt') share(); };
        look();
      } catch { if (!off) setState('ask'); }
    })();
    return () => { off = true; if (perm) perm.onchange = null; stop(); };
  }, []); // eslint-disable-line

  return <Ctx.Provider value={{ state, share }}>{children}</Ctx.Provider>;
}

/** First screen after signing in, until the browser has been asked. */
export function AskLocation() {
  const { share } = useLocationShare();
  const nav = useNavigate();
  return (
    <div className="cbb-gate">
      <i><Icon name="pin" size={36} stroke={1.6} /></i>
      <h1>Share your location</h1>
      <p>The admin and owner see where you are on the map while you are signed in. It stops when you sign out.</p>
      <button className="cbb-btn" onClick={share}>Share location</button>
      <button className="cbb-link" onClick={() => nav('/branch/sign-out', { replace: true })}>Sign out</button>
    </div>
  );
}

/** Around every screen that records something. */
export function NeedLocation({ children }: { children: ReactNode }) {
  const { state } = useLocationShare();
  return state === 'blocked' ? <Pushed title="Location needed" back="/"><Main><Blocked /></Main></Pushed> : <>{children}</>;
}

export function Blocked() {
  const { share } = useLocationShare();
  return (
    <section className="cbb-card form" role="alert">
      <div className="cbb-stack gap"><h2 className="cbb-h2">Location is blocked</h2><span className="cbb-after">Sales can't be recorded while location is blocked. The admin has been told. Allow location for this site in the browser's settings, then try again.</span></div>
      <button className="cbb-btn mid" onClick={share}>Try again</button>
    </section>
  );
}
