import { Navigate, Route, Routes, NavLink as RLink, useLocation } from 'react-router-dom';
import { Burger, Center, Group, Loader, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useAuth, Me } from './auth';
import { api } from './api';
import { dayLabel, roleName, todayPk } from './format';
import { Count } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Approvals from './pages/Approvals';
import Customers from './pages/Customers';
import CustomerDetail from './pages/CustomerDetail';
import Ledgers from './pages/Ledgers';
import Handovers from './pages/Handovers';
import Stock from './pages/Stock';
import Today from './pages/Today';
import DayClose from './pages/DayClose';
import Setup from './pages/Setup';
import Bank from './pages/Bank';
import Audit from './pages/Audit';
import Store from './pages/Store';
import Reports from './pages/Reports';
import NotificationsPage from './pages/Notifications';
import Register from './pages/Register';
import Riders from './pages/Riders';
import MapPage from './pages/MapPage';
import BranchApp from './branch/BranchApp';
import { BranchLogin } from './branch/Account';

type Item = { to: string; label: string; roles: Me['role'][]; badge?: 'approvals' | 'store' | 'notices' };
const NAV: Item[] = [
  { to: '/', label: 'Dashboard', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/notifications', label: 'Notifications', roles: ['OWNER', 'ADMIN'], badge: 'notices' },
  { to: '/register', label: 'Register', roles: ['OWNER', 'ADMIN'] },
  { to: '/riders', label: 'Rider activity', roles: ['OWNER', 'ADMIN'] },
  { to: '/today', label: "Today's activity", roles: ['OWNER', 'ADMIN'] },
  { to: '/approvals', label: 'Approvals', roles: ['OWNER', 'ADMIN'], badge: 'approvals' },
  { to: '/customers', label: 'Customers', roles: ['OWNER', 'ADMIN'] },
  { to: '/store', label: 'Store orders', roles: ['OWNER', 'ADMIN'], badge: 'store' },
  { to: '/map', label: 'Map', roles: ['OWNER', 'ADMIN'] },
  { to: '/reports', label: 'Reports', roles: ['OWNER', 'ADMIN'] },
  { to: '/ledgers', label: 'Ledgers', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/handovers', label: 'Handovers', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/stock', label: 'Stock', roles: ['OWNER', 'ADMIN'] },
  { to: '/bank', label: 'JazzCash & bank', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/day-close', label: 'Day close', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/setup', label: 'Setup', roles: ['OWNER', 'ADMIN'] },
  { to: '/audit', label: 'Audit trail', roles: ['OWNER', 'ADMIN'] },
];

export default function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Center mih="100vh"><Loader /></Center>;
  if (!me) return loc.pathname.startsWith('/branch') ? <BranchLogin /> : <Login />;
  if (me.role === 'RIDER') return <Center mih="100vh" p="md"><Text>Riders use the rider app on their phone.</Text></Center>;
  if (me.role === 'BRANCH_REP') return <BranchApp />;
  return <BackOffice me={me} />;
}

function BackOffice({ me }: { me: Me }) {
  const [opened, { toggle, close }] = useDisclosure();
  const { signOut } = useAuth();
  const loc = useLocation();
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard'), enabled: me.role !== 'ACCOUNTANT', refetchInterval: 60_000 });
  const items = NAV.filter((n) => n.roles.includes(me.role));
  // an address of another role's page (typed, or left over from the last person signed in) goes to the dashboard
  if (NAV.some((n) => n.to !== '/' && loc.pathname.startsWith(n.to)) && !items.some((n) => n.to !== '/' && loc.pathname.startsWith(n.to))) return <Navigate to="/" replace />;
  const counts = { approvals: dash.data?.approvals?.total, store: dash.data?.storeOrders, notices: dash.data?.notifications };
  return (
    <div className="cb-office">
      <header className="cb-header">
        <Group gap="xs" wrap="nowrap" miw={0}>
          <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" color="#FFFFFF" aria-label="Menu" />
          <div className="cb-brand"><span className="cb-logo">Cyan Bay</span><span className="cb-who">{dayLabel(todayPk())} · signed in as {me.name}{me.name !== roleName[me.role] && ` (${roleName[me.role]})`}</span></div>
        </Group>
        <button type="button" className="cb-signout" onClick={signOut}>Sign out</button>
      </header>
      <div className="cb-body">
      <nav className="cb-nav" aria-label="Pages" data-open={opened || undefined}>
        {items.map((n) => (
          <RLink key={n.to} to={n.to} end={n.to === '/'} onClick={close}>{n.label}{n.badge && counts[n.badge] ? <Count>{counts[n.badge]}</Count> : null}</RLink>
        ))}
      </nav>
      <main className="cb-main">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/today" element={<Today />} />
          <Route path="/approvals" element={<Approvals />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/ledgers" element={<Ledgers />} />
          <Route path="/handovers" element={<Handovers />} />
          <Route path="/stock" element={<Stock />} />
          <Route path="/bank" element={<Bank />} />
          <Route path="/day-close" element={<DayClose />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="/store" element={<Store />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/register" element={<Register />} />
          <Route path="/riders" element={<Riders />} />
          <Route path="/profit-loss" element={<Navigate to="/reports/pnl" replace />} />
          <Route path="/cash-flow" element={<Navigate to="/reports/cashflow" replace />} />
          <Route path="/litres" element={<Navigate to="/reports/water" replace />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/reports/:tab" element={<Reports />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      </div>
    </div>
  );
}
