import { ReactNode, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import { useHome } from './data';
import { dayLabel, fmt, time12, todayPk } from './format';
import { FORMS, FormKey } from './forms';
import { LocationGate, useLocationState } from './location';
import { Svg, UiProvider } from './ui';
import SignIn from './screens/SignIn';
import Home from './screens/Home';
import { EditForm, NewForm } from './screens/TxForm';
import Entries from './screens/Entries';
import Ledger from './screens/Ledger';
import Handover from './screens/Handover';
import Close from './screens/Close';
import Store from './screens/Store';

const ICONS = {
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', act: 'M12 5v14M5 12h14', store: 'M6 7h12l-1 13H7zM9 7a3 3 0 0 1 6 0', entries: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  ledger: 'M4 5h16v14H4zM4 9h16M9 9v10', handover: 'M4 12h12M12 6l6 6-6 6', close: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
};
const TITLES: Record<string, string> = { '/': 'Home', '/entries': "Today's entries", '/ledger': 'My ledger', '/handover': 'Handover', '/close': 'Close day', '/store': 'Store' };
const ACTIONS: [string, string, string][] = [['/entries', "Today's entries", ICONS.entries], ['/ledger', 'My ledger', ICONS.ledger], ['/handover', 'Handover', ICONS.handover], ['/close', 'Close day', ICONS.close]];

export default function App() {
  const { status, retry } = useAuth();
  return (
    <div className="app">
      {status === 'out' && <SignIn />}
      {status === 'offline' && <div className="loc-off"><span className="h22">Data didn't load</span><span className="lead">Check the internet, then try again.</span><button className="btn-main" onClick={retry}>Try again</button></div>}
      {status === 'in' && <UiProvider><LocationGate><Shell /></LocationGate></UiProvider>}
    </div>
  );
}

function Shell() {
  const nav = useNavigate();
  const { pathname: path, state } = useLocation();
  const [sheet, setSheet] = useState(false);
  const { isError } = useHome();
  const form = path.startsWith('/new/') ? FORMS[path.slice(5) as FormKey] : path === '/edit' ? FORMS[(state as any)?.form as FormKey] : undefined;
  const go = (to: string) => { setSheet(false); nav(to); };
  const tab = (label: string, icon: string, active: boolean, onClick: () => void) => (
    <button onClick={onClick} aria-current={active ? 'page' : undefined} aria-expanded={label === 'Actions' ? sheet : undefined}><Svg d={icon} w={active ? 1.9 : 1.8} />{label}</button>
  );
  return (
    <>
      <Header title={form?.label ?? TITLES[path] ?? 'Home'} showCash={path === '/'} />
      <Main key={path}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/new/:form" element={<NewForm />} />
          <Route path="/edit" element={<EditForm />} />
          <Route path="/entries" element={<Entries />} />
          <Route path="/ledger" element={<Ledger />} />
          <Route path="/handover" element={<Handover />} />
          <Route path="/close" element={<Close />} />
          <Route path="/store" element={<Store />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <span className="sync">{isError ? 'Could not reach the server. What you see may be out of date.' : 'Live: reading and saving the shared database.'}</span>
      </Main>
      {sheet && (
        <div className="sheet-shade" onKeyDown={(e) => { if (e.key === 'Escape') setSheet(false); }}>
          <button className="sheet-close" onClick={() => setSheet(false)} aria-label="Close actions" />
          <section role="dialog" aria-label="Actions" className="sheet">
            {ACTIONS.map(([to, label, icon], i) => <button key={to} autoFocus={!i} onClick={() => go(to)}><Svg d={icon} />{label}</button>)}
          </section>
        </div>
      )}
      <nav aria-label="Main" className="tabs">
        {tab('Home', ICONS.home, path === '/' && !sheet || (!!form && !sheet), () => go('/'))}
        {tab('Actions', ICONS.act, sheet || ACTIONS.some(([to]) => to === path), () => setSheet(!sheet))}
        {tab('Store', ICONS.store, path === '/store' && !sheet, () => go('/store'))}
      </nav>
    </>
  );
}

const Main = ({ children }: { children: ReactNode }) => <main>{children}</main>;

function Header({ title, showCash }: { title: string; showCash: boolean }) {
  const { me, signOut } = useAuth();
  const { data: h } = useHome();
  const loc = useLocationState();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  return (
    <header>
      <div className="head-top">
        <div className="col2">
          <span className="head-sub">{me!.name} · {me!.branch?.name}</span>
          <span className="h20">{title}</span>
          {loc === 'on' && <span className="loc-on"><i />Location shared</span>}
          {loc === 'waiting' && <span className="loc-on wait"><i />Finding your location</span>}
          {loc === 'unavailable' && <span className="loc-on wait"><i />Location not available</span>}
        </div>
        <div className="head-right"><span className="head-sub">{dayLabel(todayPk())} · {time12(now)}</span><button className="signout" onClick={signOut}>Sign out</button></div>
      </div>
      {showCash && (
        <div className="cash">
          <div className="col2"><span className="head-sub">Cash with me</span><span className="cash-now">PKR {h ? fmt(h.cash.inHand) : '…'}</span></div>
          <div className="col2 end"><span className="cash-sub">Sales today PKR {h ? fmt(h.salesToday) : '…'}</span>{!!h?.cash.inTransit && <span className="cash-sub transit">PKR {fmt(h.cash.inTransit)} in transit</span>}</div>
        </div>
      )}
    </header>
  );
}
