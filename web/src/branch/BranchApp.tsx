import { ReactNode, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { todayPk } from '../format';
import { dayText } from './data';
import { Icon, IconName, UiProvider } from './kit';
import { AskLocation, LocationProvider, NeedLocation, useLocationShare } from './Location';
import Home from './Home';
import Counter from './Counter';
import Rentals from './Rentals';
import { Expense, HandOver, Handovers, Payment } from './Cash';
import { EditEntry, Entries, Ledger } from './Records';
import Close from './Close';
import Shop from './Shop';
import { ChangePassword, Profile, SignOut } from './Account';
import './branch.css';

const ACTIONS: [string, string, string, IconName][] = [
  ['/entries', "Today's entries", 'See and correct what you recorded', 'list'],
  ['/ledger', 'My ledger', 'Cash and inventory by date', 'book'],
  ['/handover', 'Handover', 'Send or receive cash and stock', 'swap'],
  ['/day-close', 'Close day', 'Count cash, stock and the meter', 'lock'],
];

/** Branch rep's app: Home and Store tabs, an Actions sheet, and every other screen opened on top. */
export default function BranchApp() {
  return <div className="cbb-app"><UiProvider><LocationProvider><Screens /></LocationProvider></UiProvider></div>;
}

function Screens() {
  const { me } = useAuth();
  const { state } = useLocationShare();
  const path = useLocation().pathname;
  if (path === '/branch/sign-out') return <SignOut />;
  if (!me!.branch) return <NoBranch />;
  if (state === 'checking') return null;
  if (state === 'ask') return <AskLocation />;
  const rec = (x: ReactNode) => <NeedLocation>{x}</NeedLocation>;
  return (
    <Routes>
      <Route path="/" element={<Tab><Home /></Tab>} />
      <Route path="/store" element={<Tab><Shop /></Tab>} />
      <Route path="/refill" element={rec(<Counter key="refill" group="refill" />)} />
      <Route path="/sell" element={rec(<Counter key="sell" group="sell" />)} />
      <Route path="/payment" element={rec(<Payment />)} />
      <Route path="/rent" element={rec(<Rentals key="out" mode="out" />)} />
      <Route path="/return" element={rec(<Rentals key="back" mode="back" />)} />
      <Route path="/expense" element={rec(<Expense />)} />
      <Route path="/entries" element={<Entries />} />
      <Route path="/entries/edit" element={rec(<EditEntry />)} />
      <Route path="/ledger" element={<Ledger />} />
      <Route path="/handover" element={<Handovers />} />
      <Route path="/handover/new" element={<HandOver />} />
      <Route path="/day-close" element={<Close />} />
      <Route path="/profile" element={<Profile />} />
      <Route path="/profile/password" element={<ChangePassword />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function NoBranch() {
  const nav = useNavigate();
  return <div className="cbb-gate"><i><Icon name="alert" size={36} stroke={1.6} /></i><h1>No branch is set for you</h1><p>Ask the owner to assign you to a branch, then sign in again.</p><button className="cbb-btn" onClick={() => nav('/branch/sign-out', { replace: true })}>Sign out</button></div>;
}

function Tab({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const nav = useNavigate();
  const path = useLocation().pathname;
  const { state } = useLocationShare();
  const [open, setOpen] = useState(false);
  const tab = (to: string, label: string, icon: IconName) => <button aria-current={!open && path === to ? 'page' : undefined} onClick={() => { setOpen(false); nav(to); }}><Icon name={icon} />{label}</button>;
  return (
    <>
      <header className="cbb-head">
        <div className="cbb-head-name"><b>{me!.branch!.name}</b><span>{me!.name} · {dayText(todayPk())}</span><span className={'cbb-loc ' + state}><Icon name="pin" size={12} />{state === 'on' ? 'Location shared' : state === 'blocked' ? 'Location blocked' : 'Location not available'}</span></div>
        <button className="cbb-round line" aria-label="Profile" onClick={() => nav('/profile')}><Icon name="person" stroke={1.8} /></button>
      </header>
      {children}
      <nav className="cbb-tabs" aria-label="Main">
        {tab('/', 'Home', 'home')}
        <button aria-expanded={open} aria-current={open ? 'page' : undefined} onClick={() => setOpen(!open)}><Icon name="grid" />Actions</button>
        {tab('/store', 'Store', 'store')}
      </nav>
      {open && <div className="cbb-shade" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
        <section className="cbb-sheet" role="dialog" aria-modal="true" aria-label="Actions">
          <h2>Actions</h2>
          <div>{ACTIONS.map(([to, label, sub, icon], i) => <button key={to} className="cbb-act wide" autoFocus={!i} onClick={() => nav(to)}><span className="cbb-disc"><Icon name={icon} /></span><span className="cbb-stack grow">{label}<span className="cbb-sub">{sub}</span></span><Icon name="next" size={18} /></button>)}</div>
          <button className="cbb-btn plain" onClick={() => setOpen(false)}>Close</button>
        </section>
      </div>}
    </>
  );
}
