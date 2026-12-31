import { createContext, ReactNode, useContext, useEffect, useId, useState } from 'react';
import { useLocation } from 'react-router-dom';

export const Svg = ({ d, size = 22, w = 1.8 }: { d: string; size?: number; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const EYE = 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';
const EYE_OFF = 'M9.9 5.2A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M17.9 17.9A10 10 0 0 1 12 19C5.6 19 2 12 2 12a18.5 18.5 0 0 1 5-5.9M3 3l18 18';

/** Password field with an eye button that shows or hides what was typed. */
export function PasswordField({ label, value, onChange, placeholder, isNew }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; isNew?: boolean }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="field g6">
      <label htmlFor={id}>{label}</label>
      <div className="pw">
        <input id={id} className="in h48 r12" type={shown ? 'text' : 'password'} autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} aria-controls={id} onMouseDown={(e) => e.preventDefault()} onClick={() => setShown(!shown)}><Svg d={shown ? EYE_OFF : EYE} size={20} /></button>
      </div>
    </div>
  );
}

export interface Ask { title: string; text: string; ok: string; reason?: string; run: (reason: string) => unknown }
const Ctx = createContext<{ toast: (t: string) => void; ask: (a: Ask) => void }>(null as any);
export const useUi = () => useContext(Ctx);

/** The message at the bottom after something is saved, and the "are you sure" box. */
export function UiProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; at: number } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [reason, setReason] = useState('');
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }, [toast]);
  const path = useLocation().pathname;
  // moving to another screen clears both, except a message set by the save that moved here
  useEffect(() => { setAsk(null); setToast((t) => (t && Date.now() - t.at < 500 ? t : null)); }, [path]);
  return (
    <Ctx.Provider value={{ toast: (text) => setToast({ text, at: Date.now() }), ask: (a) => { setReason(''); setAsk(a); } }}>
      {children}
      {toast && <div role="status" className="toast">{toast.text}</div>}
      {ask && (
        <div className="cfm-shade" onKeyDown={(e) => { if (e.key === 'Escape') setAsk(null); }}>
          <section role="alertdialog" aria-modal="true" aria-label={ask.title} className="cfm">
            <span className="cfm-title">{ask.title}</span>
            <span className="cfm-text">{ask.text}</span>
            {ask.reason && <label className="field">{ask.reason}<input type="text" className="in h44" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
            <div className="cfm-btns">
              <button className="cfm-no" autoFocus={!ask.reason} onClick={() => setAsk(null)}>Go back</button>
              <button className="cfm-yes" disabled={!!ask.reason && reason.trim().length < 5} onClick={() => { setAsk(null); ask.run(reason.trim()); }}>{ask.ok}</button>
            </div>
          </section>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** Two or more buttons where one is chosen. `kind` is the look: teal outline, dark tab, small product or category chip. */
export function Choice<T extends string>({ kind, options, value, onPick }: { kind: 'outline' | 'tab' | 'prod' | 'cat'; options: [T, string][]; value: T; onPick: (v: T) => void }) {
  return <div className={'choice ' + kind}>{options.map(([v, label]) => <button key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{label}</button>)}</div>;
}

export const Err = ({ children }: { children: ReactNode }) => (children ? <div role="alert" className="err">{children}</div> : null);
export const LoadErr = ({ error }: { error: unknown }) => (error ? <Err>{(error as Error).message}</Err> : null);
