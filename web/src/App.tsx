import { Navigate, Route, Routes, NavLink as RLink, useLocation } from 'react-router-dom';
import { AppShell, Badge, Burger, Center, Group, Loader, NavLink, ScrollArea, Text, Button } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useAuth, Me } from './auth';
import { api } from './api';
import { roleName } from './format';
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
import Litres from './pages/Litres';
import { CashFlow, ProfitLoss } from './pages/Finance';
import Riders from './pages/Riders';
import MapPage from './pages/MapPage';
import BranchApp from './branch/BranchApp';
import { BranchLogin } from './branch/Account';

type Item = { to: string; label: string; roles: Me['role'][]; badge?: 'approvals' | 'store' | 'notices' };
const NAV: Item[] = [
  { to: '/', label: 'Dashboard', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/notifications', label: 'Notifications', roles: ['OWNER', 'ADMIN'], badge: 'notices' },
  { to: '/register', label: 'Register', roles: ['OWNER'] },
  { to: '/cash-flow', label: 'Cash flow', roles: ['OWNER'] },
  { to: '/profit-loss', label: 'Profit & loss', roles: ['OWNER'] },
  { to: '/litres', label: 'Litres sold', roles: ['OWNER', 'ADMIN'] },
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
  { to: '/bank', label: 'JazzCash & bank', roles: ['OWNER', 'ACCOUNTANT'] },
  { to: '/day-close', label: 'Day close', roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'] },
  { to: '/setup', label: 'Setup', roles: ['OWNER'] },
  { to: '/audit', label: 'Audit trail', roles: ['OWNER'] },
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
  return (
    <AppShell header={{ height: 56 }} navbar={{ width: 230, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group><Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" /><Text fw={700} c="teal.8">Cyan Bay</Text></Group>
          <Group gap="xs"><Text size="sm">{me.name} · {roleName[me.role]}</Text><Button size="xs" variant="default" onClick={signOut}>Sign out</Button></Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs"><AppShell.Section grow component={ScrollArea}>
        {items.map((n) => (
          <NavLink key={n.to} component={RLink} to={n.to} label={n.label} onClick={close}
            active={n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to)}
            rightSection={n.badge === 'approvals' && dash.data?.approvals?.total ? <Badge size="sm" color="red">{dash.data.approvals.total}</Badge> : n.badge === 'store' && dash.data?.storeOrders ? <Badge size="sm" color="orange">{dash.data.storeOrders}</Badge> : n.badge === 'notices' && dash.data?.notifications ? <Badge size="sm" color="red">{dash.data.notifications}</Badge> : null} />
        ))}
      </AppShell.Section></AppShell.Navbar>
      <AppShell.Main>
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
          <Route path="/litres" element={<Litres />} />
          <Route path="/profit-loss" element={<ProfitLoss />} />
          <Route path="/cash-flow" element={<CashFlow />} />
          <Route path="/riders" element={<Riders />} />
          <Route path="/reports/pnl" element={<Navigate to="/profit-loss" replace />} />
          <Route path="/reports/cashflow" element={<Navigate to="/cash-flow" replace />} />
          <Route path="/reports/water" element={<Navigate to="/litres" replace />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/reports/:tab" element={<Reports />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </AppShell.Main>
    </AppShell>
  );
}
