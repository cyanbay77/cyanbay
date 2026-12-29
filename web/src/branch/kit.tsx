import { createContext, ReactNode, useContext, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api';

/** Small parts shared by the branch app's screens. Styles are in branch.css. */

const PATHS = {
  drop: 'M10 2.5s5 5.4 5 9.2a5 5 0 0 1-10 0c0-3.8 5-9.2 5-9.200z',
  bottle: 'M7.500 2.500h5M8.300 2.500v2.300L6 7v9.500q0 1 1 1h6q1 0 1-1V7l-2.300-2.200V2.500M6 10.500h8',
  wallet: 'M15.800 5.800V4.200q0-1.700-1.600-1.700h-10a1.700 1.700 0 0 0 0 3.300h12.500q.8 0 .8.9V10H15a1.700 1.700 0 0 0 0 3.300h2.500q.8 0 .8-.8v-1.700M2.500 4.200v11.600q0 1.700 1.700 1.700h12.500q.8 0 .8-.8v-3.400',
  lock: 'M5.800 9.200h8.400q1.600 0 1.600 1.600v5.100q0 1.600-1.600 1.600H5.800q-1.600 0-1.600-1.600v-5.100q0-1.600 1.600-1.600zM6.700 9.200V5.800a3.300 3.300 0 0 1 6.600 0v3.400',
  person: 'M13.300 6.700a3.300 3.300 0 1 1-6.600 0 3.300 3.300 0 0 1 6.600 0zM3.300 17.500a6.700 6.700 0 0 1 13.400 0',
  out: 'M5.800 14.200l8.400-8.400M7.500 5.800h6.700v6.700',
  eye: 'M1.700 10S4.700 4.200 10 4.200 18.300 10 18.300 10 15.300 15.800 10 15.800 1.700 10 1.700 10zM12.500 10a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z',
  eyeOff: 'M8.200 4.400A8 8 0 0 1 10 4.200c5.300 0 8.300 5.800 8.300 5.800a15 15 0 0 1-1.800 2.600M11.800 11.800a2.500 2.500 0 1 1-3.600-3.600M14.900 14.900A8.400 8.400 0 0 1 10 15.800C4.700 15.800 1.700 10 1.700 10a15.400 15.400 0 0 1 4.200-4.900M2.500 2.500l15 15',
  back: 'M12.500 4l-6 6 6 6',
  next: 'M7.500 15l5-5-5-5',
  check: 'M4.200 10.400l3.700 3.700 7.900-7.900',
  alert: 'M10 6v5M10 14v.1M17.500 10a7.500 7.500 0 1 1-15 0 7.500 7.500 0 0 1 15 0z',
  home: 'M3 9.200L10 3l7 6.200M4.800 8v7.500q0 1.500 1.500 1.500h7.400q1.500 0 1.500-1.500V8M8 17v-4.500h4V17',
  grid: 'M3 3h5.500v5.500H3zM11.500 3H17v5.500h-5.500zM3 11.500h5.500V17H3zM11.500 11.500H17V17h-5.500z',
  store: 'M3.500 8.500V16q0 1 1 1h11q1 0 1-1V8.500M2.500 6.500L4 3h12l1.500 3.500a2.500 2.500 0 0 1-5 0 2.500 2.500 0 0 1-5 0 2.500 2.500 0 0 1-5 0zM8 17v-4h4v4',
  list: 'M7 5h10M7 10h10M7 15h10M3 5h.1M3 10h.1M3 15h.1',
  book: 'M4 4.500q0-1.500 1.500-1.500H16v14H5.500Q4 17 4 15.500zM4 15.500Q4 14 5.500 14H16M7.500 6.500h5',
  swap: 'M3 7h13M12.500 3.500L16 7l-3.500 3.500M17 13H4M7.500 9.500L4 13l3.500 3.500',
  back2: 'M4 8h8.500a4 4 0 0 1 0 8H7M7.500 4.500L4 8l3.500 3.500',
  cart: 'M2.500 3h2l2 9.500h8.500l2-7H5.300M7.500 16.500h.1M14 16.500h.1',
  pin: 'M10 17.500s-5.500-5-5.500-9a5.500 5.500 0 0 1 11 0c0 4-5.500 9-5.500 9zM12 8.500a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  edit: 'M4 16l.8-3.500L13 4.300q.8-.8 1.600 0l1.100 1.100q.8.8 0 1.600L7.500 15.200z',
  qr: 'M3.300 2.500h4.200q.8 0 .8.8v4.200q0 .8-.8.8H3.300q-.8 0-.8-.8V3.300q0-.8.8-.8zM12.500 2.500h4.200q.8 0 .8.8v4.200q0 .8-.8.8h-4.200q-.8 0-.8-.8V3.300q0-.8.8-.8zM3.300 11.700h4.200q.8 0 .8.8v4.200q0 .8-.8.8H3.300q-.8 0-.8-.8v-4.200q0-.8.8-.8zM17.500 11.700v.8M11.700 17.500h.8M14.200 17.500h3.300V15M11.700 11.700h2.500v2.500h-2.500z',
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 20, stroke = 2 }: { name: IconName; size?: number; stroke?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

/** Password field with an eye button that shows or hides what was typed. */
export function PasswordField({ label, value, onChange, placeholder, isNew }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; isNew?: boolean }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="cbb-field">
      <label htmlFor={id}>{label}</label>
      <div className="cbb-pw">
        <input id={id} className="cbb-input" type={shown ? 'text' : 'password'} autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} aria-controls={id} onMouseDown={(e) => e.preventDefault()} onClick={() => setShown(!shown)}><Icon name={shown ? 'eyeOff' : 'eye'} stroke={1.7} /></button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ messages and confirm sheet
interface Ask { title: string; reason?: string; lines?: [string, ReactNode][]; text?: string; ok?: string; danger?: boolean }
interface Ui { toast: (text: string) => void; fail: (e: unknown) => void; ask: (a: Ask, onYes: (reason: string) => unknown) => void }
const Ctx = createContext<Ui>(null as any);
export const useUi = () => useContext(Ctx);

/** Keeps the saved / not saved message and the confirm sheet. Every save asks first, as before. */
export function UiProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [ask, setAsk] = useState<(Ask & { yes: (reason: string) => unknown }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = (text: string, bad: boolean) => { clearTimeout(timer.current); setMsg({ text, bad }); timer.current = setTimeout(() => setMsg(null), bad ? 9000 : 5000); };
  useEffect(() => () => clearTimeout(timer.current), []);
  // a "saved" message goes away on the next tap anywhere; a "not saved" one stays until it is dismissed or times out
  useEffect(() => {
    if (!msg || msg.bad) return;
    const off = () => setMsg(null);
    window.addEventListener('pointerdown', off, true);
    return () => window.removeEventListener('pointerdown', off, true);
  }, [msg]);
  const close = () => { if (!busy) setAsk(null); };
  const yes = async () => { if (busy || !ask) return; setBusy(true); try { await ask.yes(reason.trim()); } finally { setBusy(false); setAsk(null); } };
  const ui: Ui = {
    toast: (t) => show(t, false),
    fail: (e) => show('Not saved. ' + (e instanceof ApiError ? e.message : String(e)), true),
    ask: (a, onYes) => { setMsg(null); setReason(''); setAsk({ ...a, yes: onYes }); },
  };
  return (
    <Ctx.Provider value={ui}>
      {children}
      {msg && <div className={'cbb-toast' + (msg.bad ? ' bad' : '')} role={msg.bad ? 'alert' : 'status'}><Icon name={msg.bad ? 'alert' : 'check'} size={22} /><span>{msg.text}</span><button aria-label="Dismiss" onClick={() => setMsg(null)}>×</button></div>}
      {ask && (
        <div className="cbb-shade" onClick={(e) => { if (e.target === e.currentTarget) close(); }} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <section className="cbb-sheet" role="alertdialog" aria-modal="true" aria-label={ask.title}>
            <h2>{ask.title}</h2>
            {ask.lines && <div>{ask.lines.map(([k, v]) => <div className="cbb-kv" key={k}><span>{k}</span><b>{v}</b></div>)}</div>}
            {ask.text && <p>{ask.text}</p>}
            {ask.reason && <label className="cbb-field">{ask.reason}<input className="cbb-input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></label>}
            <div className="cbb-two"><button className="cbb-btn plain" onClick={close} disabled={busy}>Back</button><button className={'cbb-btn' + (ask.danger ? ' danger' : '')} onClick={yes} disabled={busy || (!!ask.reason && reason.trim().length < 5)} autoFocus={!ask.reason}>{busy ? 'Saving…' : ask.ok ?? 'Save'}</button></div>
          </section>
        </div>
      )}
    </Ctx.Provider>
  );
}

// ------------------------------------------------------------ layout
export const Main = ({ children }: { children: ReactNode }) => <main className="cbb-main">{children}</main>;

/** Screen opened from a tab: teal header with a back button. */
export function Pushed({ title, back, children }: { title: string; back: string; children: ReactNode }) {
  const nav = useNavigate();
  return <><header className="cbb-head pushed"><button className="cbb-round" aria-label="Back" onClick={() => nav(back)}><Icon name="back" stroke={2.2} /></button><span className="cbb-head-title">{title}</span></header>{children}</>;
}

/** Bar above the tabs: what is being saved and the one button that saves it. */
export const Bar = ({ label, value, action, disabled, onClick }: { label?: string; value?: string; action: string; disabled?: boolean; onClick: () => void }) => (
  <div className="cbb-bar">{value && <div className="cbb-stack"><span className="cbb-sub">{label}</span>{value}</div>}<button className="cbb-btn" disabled={disabled} onClick={onClick}>{action}</button></div>
);

export const Seg = ({ value, onChange, data }: { value: string; onChange: (v: string) => void; data: [string, string][] }) => (
  <div className="cbb-seg">{data.map(([v, l]) => <button key={v} aria-pressed={v === value} onClick={() => { if (v !== value) onChange(v); }}>{l}</button>)}</div>
);

export const LockNote = () => <div className="cbb-note bad">Your day is closed. New entries and corrections can't be saved until the owner reopens it. Handovers still work.</div>;

// ------------------------------------------------------------ inputs
/** Whole numbers only; empty stays empty. */
export const NumInput = ({ value, onChange, className = 'num', placeholder = '0', ...rest }: { value: number | ''; onChange: (v: number | '') => void; className?: string; placeholder?: string; 'aria-label'?: string; disabled?: boolean }) => (
  <input {...rest} className={'cbb-input ' + className} type="text" inputMode="numeric" autoComplete="off" placeholder={placeholder} value={value === '' ? '' : String(value)}
    onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 9); onChange(d === '' ? '' : Number(d)); }} />
);

export const Stepper = ({ name, value, min = 0, max = 999, onChange }: { name: string; value: number; min?: number; max?: number; onChange: (v: number) => void }) => (
  <div className="cbb-step"><button aria-label={`One ${name} less`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button><output>{value}</output><button aria-label={`One ${name} more`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button></div>
);
