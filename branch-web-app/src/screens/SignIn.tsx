import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, errText, post } from '../api';
import { useAuth } from '../auth';
import { digits } from '../format';
import { Err, PasswordField } from '../ui';

export default function SignIn() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [first, setFirst] = useState(false); // first sign-in: an SMS code, then his own password
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const enter = async (login: any) => { await signIn(login); nav('/', { replace: true }); };
  const sendCode = () => post('/auth/otp/request', { audience: 'staff', phone, purpose: 'reset' });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!phone.trim() || !pw) return setErr(first ? 'Enter the SMS code and a new password.' : 'Enter your mobile number and password.');
    run(async () => {
      if (first) return enter(await post('/auth/otp/verify', { audience: 'staff', phone, code, newPassword: pw }));
      try { await enter(await post('/auth/staff/login', { phone, password: pw })); }
      catch (x) { if (!(x instanceof ApiError && x.code === 'SET_PASSWORD')) throw x; setFirst(true); setPw(''); await sendCode(); }
    });
  };

  return (
    <div className="signin"><form onSubmit={submit} noValidate>
      <h1 className="h24">Cyan Bay · Branch</h1>
      {first ? (
        <>
          <span className="lead0">First sign-in: type the 6-digit code sent to {phone} by SMS, then choose your password.</span>
          <label className="field g6">SMS code<input className="in h48 r12" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setCode(digits(e.target.value)); setErr(''); }} placeholder="6 digits" /></label>
          <PasswordField key="new" isNew label="New password" value={pw} onChange={(v) => { setPw(v); setErr(''); }} placeholder="At least 6 characters" />
        </>
      ) : (
        <>
          <span className="lead0">Sign in to record counter sales at your branch.</span>
          <label className="field g6">Mobile number<input className="in h48 r12" type="tel" autoComplete="username" value={phone} onChange={(e) => { setPhone(e.target.value); setErr(''); }} placeholder="03xx xxxxxxx" /></label>
          <PasswordField key="current" label="Password" value={pw} onChange={(v) => { setPw(v); setErr(''); }} placeholder="Your password" />
        </>
      )}
      <button className="btn-main" disabled={busy}>{first ? 'Set password and sign in' : 'Sign in'}</button>
      {first && <><button type="button" className="signin-link" disabled={busy} onClick={() => run(sendCode)}>Send the code again</button><button type="button" className="signin-link" onClick={() => { setFirst(false); setPw(''); setCode(''); setErr(''); }}>Back</button></>}
      <Err>{err}</Err>
    </form></div>
  );
}
