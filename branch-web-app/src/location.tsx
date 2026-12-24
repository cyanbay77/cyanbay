import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { post } from './api';

export type LocState = 'checking' | 'ask' | 'waiting' | 'on' | 'off' | 'unavailable';
const Ctx = createContext<{ state: LocState }>({ state: 'checking' });
export const useLocationState = () => useContext(Ctx).state;

const SEND_EVERY = 60_000;
/** Metres between two points, close enough for a branch. */
const metres = (a: GeolocationCoordinates, b: GeolocationCoordinates) => Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180)) * 111_320;
const report = (status: string, c?: GeolocationCoordinates) => post('/branch/location', { status, ...(c ? { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy } : {}) });

/**
 * Shares the rep's location with the owner and admin while he is signed in. While he blocks it, nothing can be recorded (the API refuses too).
 * Browsers only give the location on https or localhost; elsewhere, or without a signal, it is "not available" and work goes on.
 */
export function LocationGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LocState>('checking');
  const watch = useRef<number | null>(null);
  const sent = useRef<{ at: number; c: GeolocationCoordinates } | null>(null);

  const stop = () => { if (watch.current != null) navigator.geolocation.clearWatch(watch.current); watch.current = null; };
  const block = () => { stop(); sent.current = null; setState('off'); report('BLOCKED').catch(() => {}); };
  const share = () => {
    stop();
    setState('waiting');
    watch.current = navigator.geolocation.watchPosition(async (p) => {
      const last = sent.current;
      if (last && Date.now() - last.at < SEND_EVERY && metres(last.c, p.coords) < 50) return;
      sent.current = { at: Date.now(), c: p.coords };
      try { await report('ON', p.coords); if (watch.current != null) setState('on'); } catch { sent.current = null; }
    }, (e) => {
      if (e.code === e.PERMISSION_DENIED) return block();
      sent.current = null;
      setState('unavailable'); report('UNAVAILABLE').catch(() => {});
    }, { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 });
  };

  useEffect(() => {
    if (!window.isSecureContext || !navigator.geolocation) { setState('unavailable'); report('UNAVAILABLE').catch(() => {}); return; }
    let gone = false;
    (async () => {
      const p = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
      if (gone) return;
      if (p?.state === 'granted') share(); else setState('ask'); // already allowed on this phone: no need to ask again
    })();
    return () => { gone = true; stop(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Ctx.Provider value={{ state }}>
      {children}
      {state === 'ask' && (
        <div className="loc-shade">
          <section role="dialog" aria-modal="true" aria-label="Share your location" className="loc-sheet">
            <span className="h20">Share your location</span>
            <span className="lead">The admin and owner see where you are on the map while you are signed in. Your browser asks next: choose Allow.</span>
            <button className="btn-main" onClick={share}>Allow location</button>
            <button className="btn-plain" onClick={block}>Block</button>
          </section>
        </div>
      )}
      {state === 'off' && (
        <div className="loc-off">
          <span className="h22">Location is needed</span>
          <span className="lead">Sales can't be recorded while location is blocked. Allow location for this site, then try again. The admin has been told.</span>
          <button className="btn-main" onClick={() => setState('ask')}>Try again</button>
        </div>
      )}
    </Ctx.Provider>
  );
}
