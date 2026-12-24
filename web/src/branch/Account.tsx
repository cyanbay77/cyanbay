import { ReactNode, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, post } from '../api';
import { useAuth } from '../auth';
import { pkr, roleName } from '../format';
import { phoneText, useHome } from './data';
import { Icon, Main, Pushed, useUi } from './kit';
import logo from './assets/logo.png';
import './branch.css';

/** Teal hero with the logo and a white sheet, as in the customer app. */
function AuthPage({ onBack, onSubmit, children }: { onBack?: () => void; onSubmit: () => void; children: ReactNode }) {
  return (
    <div className="cbb-auth">
      <div className="cbb-hero">
        <i style={{ right: -46, top: -40, width: 150, height: 150 }} /><i style={{ left: -50, top: 150, width: 130, height: 130 }} /><i style={{ right: 28, top: 180, width: 44, height: 44 }} />
        <div className="cbb-hero-logo"><img src={logo} alt="Cyan Bay" /></div>
        {onBack && <button type="button" className="cbb-round" aria-label="Back" onClick={onBack}><Icon name="back" stroke={2.2} /></button>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>{children}</form>
    </div>
  );
}

function useRun() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await f(); } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); } finally { setBusy(false); } };
  return { busy, err, setErr, run };
}

/** SMS code, then a new password: first sign-in, forgotten password and change password. */
function CodeForm({ phone, onBack, onDone, sendFirst }: { phone: string; onBack: () => void; onDone: (d: any) => Promise<unknown>; sendFirst: boolean }) {
  const { busy, err, run } = useRun();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const send = () => run(async () => { await post('/auth/otp/request', { audience: 'staff', phone, purpose: 'reset' }); setSent(true); });
  const once = useRef(false);
  useEffect(() => { if (sendFirst && !once.current) { once.current = true; send(); } }, []); // eslint-disable-line
  return (
    <AuthPage onBack={onBack} onSubmit={() => run(async () => onDone(await post('/auth/otp/verify', { audience: 'staff', phone, code, newPassword: pw })))}>
      <div className="lead"><h1>Enter the SMS code</h1><p>{sent ? `Sent to ${phoneText(phone)}. Then choose a password.` : busy ? `Sending a code to ${phoneText(phone)}…` : 'Then choose a password.'}</p></div>
      <label className="cbb-field">6-digit SMS code<input className="cbb-input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
      <label className="cbb-field">New password<input className="cbb-input" type="password" autoComplete="new-password" placeholder="At least 6 characters" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      {err && <div className="cbb-note bad" role="alert">{err}</div>}
      <button className="cbb-btn" style={{ marginTop: 14 }} disabled={busy || code.length < 6 || pw.length < 6}>Set password and sign in</button>
      <button type="button" className="cbb-link" disabled={busy} onClick={send}>Send the code again</button>
    </AuthPage>
  );
}

/** Branch sign-in, at /branch. The management sign-in for the other roles stays as it is. */
export function BranchLogin() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const { busy, err, setErr, run } = useRun();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'pw' | 'code'>('pw');
  const done = async (d: any) => {
    if (d.user?.role === 'RIDER') { setMode('pw'); setErr('Riders use the rider app on their phone.'); return; }
    await signIn(d.accessToken, d.refreshToken);
    nav('/', { replace: true });
  };
  const login = () => run(async () => {
    try { await done(await post('/auth/staff/login', { phone, password })); }
    catch (e) { if (e instanceof ApiError && e.code === 'SET_PASSWORD') { setMode('code'); return; } throw e; }
  });
  if (mode === 'code') return <div className="cbb-app"><CodeForm phone={phone} sendFirst onBack={() => setMode('pw')} onDone={done} /></div>;
  return (
    <div className="cbb-app">
      <AuthPage onSubmit={login}>
        <div className="lead"><h1>Branch sign in</h1><p>Use your staff mobile number to open your counter.</p></div>
        <label className="cbb-field">Mobile number<input className="cbb-input" type="tel" autoComplete="username" placeholder="03xx xxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label className="cbb-field">Password<input className="cbb-input" type="password" autoComplete="current-password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button type="button" className="cbb-link" style={{ alignSelf: 'flex-end' }} onClick={() => { if (phone.replace(/\D/g, '').length < 10) setErr('Enter your mobile number first.'); else { setErr(null); setMode('code'); } }}>First sign-in or forgot password?</button>
        {err && <div className="cbb-note bad" role="alert">{err}</div>}
        <button className="cbb-btn" disabled={busy || !phone || !password}>Sign in</button>
      </AuthPage>
    </div>
  );
}

/** Change password from the profile, with an SMS code to the rep's own number. */
export function ChangePassword() {
  const { me, signIn } = useAuth();
  const ui = useUi();
  const nav = useNavigate();
  return <CodeForm phone={me!.phone} sendFirst onBack={() => nav('/profile')} onDone={async (d) => { await signIn(d.accessToken, d.refreshToken); ui.toast('Password changed.'); nav('/profile'); }} />;
}

/** Signs out here, on a /branch address, so the branch sign-in comes next and not the management one. */
export function SignOut() {
  const { signOut } = useAuth();
  useEffect(() => { post('/branch/location', { status: 'OFF' }).catch(() => {}).finally(signOut); }, []); // eslint-disable-line
  return null;
}

export function Profile() {
  const { me } = useAuth();
  const ui = useUi();
  const nav = useNavigate();
  const products = useHome().data?.products ?? [];
  const card = (title: string, rows: [string, string][]) => <section className="cbb-card flush"><h2 className="cbb-card-title">{title}</h2>{rows.map(([k, v]) => <div className="cbb-kv" key={k}><span>{k}</span><b>{v}</b></div>)}</section>;
  return (
    <Pushed title="Profile" back="/">
      <Main>
        {card('My details', [['Name', me!.name], ['Role', roleName[me!.role]], ['Mobile number', phoneText(me!.phone)], ['Branch', me!.branch?.name ?? 'Not set']])}
        {card('Counter prices today', products.map((p) => [p.name, p.price == null ? 'Not set' : pkr(p.price)]))}
        <section className="cbb-card flush"><h2 className="cbb-card-title">Settings</h2>
          <button className="cbb-act" onClick={() => ui.ask({ title: 'Change password?', text: `We send an SMS code to ${phoneText(me!.phone)}. You set the new password with it.`, ok: 'Send code' }, () => nav('/profile/password'))}><span className="cbb-stack grow">Change password<span className="cbb-sub">We send an SMS code to your mobile number</span></span><Icon name="next" size={18} /></button>
          <button className="cbb-act danger" onClick={() => ui.ask({ title: 'Sign out?', text: 'You will need your password to sign in again.', ok: 'Sign out', danger: true }, () => nav('/branch/sign-out', { replace: true }))}>Sign out</button>
        </section>
      </Main>
    </Pushed>
  );
}
