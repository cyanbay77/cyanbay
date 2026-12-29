import { useState } from 'react';
import { Anchor, Button, PasswordInput, PasswordInputProps, Stack, TextInput, Title, Alert } from '@mantine/core';
import { post, ApiError } from '../api';
import { useAuth } from '../auth';

/** Mantine's eye button, reachable by keyboard and named for screen readers. */
function Password(props: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  return <PasswordInput {...props} visible={shown} onVisibilityChange={setShown} visibilityToggleButtonProps={{ tabIndex: 0, 'aria-label': shown ? 'Hide password' : 'Show password', 'aria-pressed': undefined, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); setShown(!shown); } } }} />;
}

/** Staff sign-in. First sign-in and forgotten password: SMS code, then a new password. Enter submits. */
export default function Login() {
  const { signIn } = useAuth();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'pw' | 'code'>('pw');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [newPw, setNewPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); } finally { setBusy(false); } };

  const done = async (d: any) => {
    if (d.user?.role === 'RIDER') { setErr('Riders use the rider app on their phone.'); return; }
    await signIn(d.accessToken, d.refreshToken);
  };
  const login = () => run(async () => {
    try { await done(await post('/auth/staff/login', { phone, password })); }
    catch (e) { if (e instanceof ApiError && e.code === 'SET_PASSWORD') { setMode('code'); throw e; } throw e; }
  });
  const sendCode = () => run(async () => { await post('/auth/otp/request', { audience: 'staff', phone, purpose: 'reset' }); setSent(true); });
  const verify = () => run(async () => done(await post('/auth/otp/verify', { audience: 'staff', phone, code, newPassword: newPw })));

  return (
    <div className="cb-office cb-login">
      <div className="cb-card">
        <form onSubmit={(e) => { e.preventDefault(); mode === 'pw' ? login() : sent ? verify() : sendCode(); }}>
          <Stack>
            <Title order={1}>Cyan Bay management</Title>
            <TextInput label="Mobile number" placeholder="03001234567" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} autoFocus />
            {mode === 'pw' ? (
              <>
                <Password key="current" label="Password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
                <Button type="submit" loading={busy}>Sign in</Button>
                <Anchor component="button" type="button" size="sm" onClick={() => { setMode('code'); setErr(null); }}>First sign-in or forgot password</Anchor>
              </>
            ) : (
              <>
                {!sent ? <Button type="submit" loading={busy}>Send me an SMS code</Button> : (
                  <>
                    <TextInput label="6-digit code" value={code} onChange={(e) => setCode(e.currentTarget.value)} maxLength={6} />
                    <Password key="new" label="New password (at least 6 characters)" value={newPw} onChange={(e) => setNewPw(e.currentTarget.value)} />
                    <Button type="submit" loading={busy}>Set password and sign in</Button>
                    <Anchor component="button" type="button" size="sm" onClick={sendCode}>Send the code again</Anchor>
                  </>
                )}
                <Anchor component="button" type="button" size="sm" onClick={() => { setMode('pw'); setSent(false); setErr(null); }}>Back to sign in</Anchor>
              </>
            )}
            {err && <Alert color="red" fw={600}>{err}</Alert>}
          </Stack>
        </form>
      </div>
    </div>
  );
}
