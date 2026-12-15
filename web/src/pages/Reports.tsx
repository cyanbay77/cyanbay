import { ReactNode, useState } from 'react';
import { Alert, Badge, Button, Group, NumberInput, ScrollArea, Select, SegmentedControl, SimpleGrid, Stack, Table, Tabs, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { dateLabel, pkr, signed, todayPk } from '../format';
import { Card, DataTable, Empty, Page, Stat, StatusBadge, confirmAction, downloadCsv, fail, ok } from '../components/ui';

const nf = new Intl.NumberFormat('en-US');
const num = (v: number) => nf.format(Math.round(v ?? 0));
const money = (v: number) => (v < 0 ? '(' + nf.format(-v) + ')' : nf.format(v)); // accounting style: brackets for negatives
const monthLabel = (m: string) => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const thisMonth = () => todayPk().slice(0, 7);
const prevMonth = (m: string, k = 1) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 - k, 1)); return d.toISOString().slice(0, 7); };
const lastDay = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

const TABS = [
  { value: 'month-end', label: 'Month-end', owner: true },
  { value: 'pnl', label: 'Profit & loss', owner: true },
  { value: 'cashflow', label: 'Cash flow', owner: true },
  { value: 'water', label: 'Water sold' },
  { value: 'branches', label: 'Branches' },
  { value: 'areas', label: 'Service areas' },
  { value: 'balances', label: 'Customer balances' },
  { value: 'segments', label: 'Customer segments' },
];

/** Reports by posting date (Pakistan dates). P&L, cash flow and month-end: owner only. The admin never sees the Master branch. */
export default function Reports() {
  const { me } = useAuth();
  const owner = me!.role === 'OWNER';
  const tabs = TABS.filter((t) => owner || !t.owner);
  const { tab } = useParams();
  const nav = useNavigate();
  const cur = tabs.find((t) => t.value === tab)?.value ?? tabs[0].value;
  return (
    <Page title="Reports">
      <Tabs value={cur} onChange={(v) => nav('/reports/' + v)} keepMounted={false}>
        <Tabs.List>{tabs.map((t) => <Tabs.Tab key={t.value} value={t.value}>{t.label}</Tabs.Tab>)}</Tabs.List>
        <Tabs.Panel value="month-end" pt="md"><MonthEnd /></Tabs.Panel>
        <Tabs.Panel value="pnl" pt="md"><Pnl /></Tabs.Panel>
        <Tabs.Panel value="cashflow" pt="md"><CashFlow /></Tabs.Panel>
        <Tabs.Panel value="water" pt="md"><Water /></Tabs.Panel>
        <Tabs.Panel value="branches" pt="md"><Branches /></Tabs.Panel>
        <Tabs.Panel value="areas" pt="md"><Areas /></Tabs.Panel>
        <Tabs.Panel value="balances" pt="md"><Balances /></Tabs.Panel>
        <Tabs.Panel value="segments" pt="md"><Segments owner={owner} /></Tabs.Panel>
      </Tabs>
    </Page>
  );
}

// ------------------------------------------------------------------ shared bits

function usePeriod() {
  const [from, setFrom] = useState(todayPk().slice(0, 8) + '01');
  const [to, setTo] = useState(todayPk());
  const presets: Record<string, () => [string, string]> = {
    today: () => [todayPk(), todayPk()],
    week: () => [addDays(todayPk(), -6), todayPk()],
    month: () => [thisMonth() + '-01', todayPk()],
    last: () => [prevMonth(thisMonth()) + '-01', lastDay(prevMonth(thisMonth()))],
    q: () => [prevMonth(thisMonth(), 2) + '-01', todayPk()],
    year: () => [todayPk().slice(0, 4) + '-01-01', todayPk()],
  };
  const picker = (
    <Group gap="xs" wrap="wrap">
      <Select w={150} placeholder="Quick pick" data={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'q', label: 'Last 3 months' }, { value: 'year', label: 'This year' }]}
        onChange={(v) => { if (v) { const [f, t] = presets[v](); setFrom(f); setTo(t); } }} />
      <TextInput type="date" value={from} max={to} onChange={(e) => setFrom(e.currentTarget.value)} aria-label="From" />
      <Text size="sm">to</Text>
      <TextInput type="date" value={to} min={from} max={todayPk()} onChange={(e) => setTo(e.currentTarget.value)} aria-label="To" />
    </Group>
  );
  return { from, to, picker };
}

const Csv = ({ name, rows }: { name: string; rows: () => Record<string, unknown>[] }) => <Button variant="default" size="sm" onClick={() => downloadCsv(name, rows())}>Export CSV</Button>;
const Bar = ({ children }: { children: ReactNode }) => <Group justify="space-between" wrap="wrap" align="end">{children}</Group>;
const R = ({ children, b }: { children: ReactNode; b?: boolean }) => <Table.Td ta="right" fw={b ? 700 : undefined} style={{ whiteSpace: 'nowrap' }}>{children}</Table.Td>;

/** A table with months as columns (P&L, cash flow). */
function MonthTable({ months, sections }: { months: string[]; sections: { title?: string; rows: { label: ReactNode; values: number[]; total?: number; bold?: boolean; color?: string }[] }[] }) {
  return (
    <ScrollArea>
      <Table striped withTableBorder miw={300 + months.length * 110} verticalSpacing={6}>
        <Table.Thead><Table.Tr><Table.Th miw={240}></Table.Th>{months.map((m) => <Table.Th key={m} ta="right">{monthLabel(m)}</Table.Th>)}{months.length > 1 && <Table.Th ta="right">Total</Table.Th>}</Table.Tr></Table.Thead>
        <Table.Tbody>
          {sections.map((s, i) => [
            s.title ? <Table.Tr key={'h' + i}><Table.Td colSpan={months.length + 2}><Text fw={700} size="sm" c="teal.8">{s.title}</Text></Table.Td></Table.Tr> : null,
            ...s.rows.map((r, j) => (
              <Table.Tr key={i + '-' + j}>
                <Table.Td fw={r.bold ? 700 : undefined}>{r.label}</Table.Td>
                {r.values.map((v, k) => <R key={k} b={r.bold}><Text span inherit c={r.color ?? (v < 0 ? 'red.7' : undefined)}>{money(v)}</Text></R>)}
                {months.length > 1 && <R b>{r.total == null ? '' : money(r.total)}</R>}
              </Table.Tr>)),
          ])}
        </Table.Tbody>
      </Table>
    </ScrollArea>
  );
}

// ------------------------------------------------------------------ month-end

function MonthEnd() {
  const [month, setMonth] = useState(prevMonth(thisMonth()));
  const { data, isLoading } = useQuery({ queryKey: ['month-end', month], queryFn: () => api('/reports/month-end', { query: { month } }) });
  return (
    <Stack>
      <Bar>
        <Group><TextInput type="month" label="Month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.currentTarget.value)} /></Group>
        {data && <Group><Csv name={`trial-balance-${month}`} rows={() => data.trialBalance.lines.map((l: any) => ({ Account: l.name, Code: l.code, Type: l.type, Debit: l.debit, Credit: l.credit }))} /></Group>}
      </Bar>
      {isLoading || !data ? <Text c="dimmed">Loading…</Text> : <>
        <Alert color={data.ready ? 'teal' : 'orange'} title={data.ready ? `${monthLabel(month)} is ready to report` : `${monthLabel(month)} is not ready yet`}>
          {data.ready ? 'Every day with entries is closed and nothing is waiting. Figures below are final unless the owner reopens a day.' : 'Clear the items marked "Must clear" so the month\'s figures stop changing.'}
        </Alert>
        <Card p="xs">
          <Table verticalSpacing={6}>
            <Table.Tbody>
              {data.checks.map((c: any) => (
                <Table.Tr key={c.key}>
                  <Table.Td w={48} ta="center"><Text fw={700} c={c.count ? (c.blocking ? 'red.7' : 'yellow.8') : 'teal.7'}>{c.count ? c.count : '✓'}</Text></Table.Td>
                  <Table.Td><Text size="sm">{c.label}</Text>{c.detail && c.count > 0 && <Text size="xs" c="dimmed">{c.detail}</Text>}</Table.Td>
                  <Table.Td><Text size="xs" c="dimmed">{c.blocking ? 'Must clear' : 'For information'}</Text></Table.Td>
                  <Table.Td ta="right">{c.link && c.count > 0 && <Button component={Link} to={c.link} size="xs" variant="subtle">Open</Button>}{c.key === 'closes' && c.count > 0 && <Button component={Link} to="/day-close" size="xs" variant="subtle">Open</Button>}</Table.Td>
                </Table.Tr>))}
            </Table.Tbody>
          </Table>
        </Card>
        {data.openDays.length > 0 && <Card><Text fw={600} mb={4}>Days not closed</Text>{data.openDays.map((o: any) => <Text key={o.role} size="sm">{o.name}: {o.dates.map(dateLabel).join(', ')}</Text>)}</Card>}
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <Stat label="Revenue" value={pkr(data.pnl.totals.revenueTotal)} />
          <Stat label="Expenses" value={pkr(data.pnl.totals.expensesTotal)} />
          <Stat label={data.pnl.totals.netTotal < 0 ? 'Net loss' : 'Net profit'} value={pkr(data.pnl.totals.netTotal)} color={data.pnl.totals.netTotal < 0 ? 'red' : 'teal'} />
        </SimpleGrid>
        <Card>
          <Group justify="space-between" mb="xs"><Text fw={600}>Trial balance at {dateLabel(data.end)}</Text><StatusBadge color={data.trialBalance.balanced ? 'teal' : 'red'}>{data.trialBalance.balanced ? 'Balanced' : 'Not balanced'}</StatusBadge></Group>
          <ScrollArea><Table striped verticalSpacing={4} miw={520}>
            <Table.Thead><Table.Tr><Table.Th>Account</Table.Th><Table.Th>Type</Table.Th><Table.Th ta="right">Debit</Table.Th><Table.Th ta="right">Credit</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {data.trialBalance.lines.map((l: any) => <Table.Tr key={l.code}><Table.Td>{l.name}</Table.Td><Table.Td><Text size="xs" c="dimmed">{l.type.toLowerCase()}</Text></Table.Td><R>{l.debit ? num(l.debit) : ''}</R><R>{l.credit ? num(l.credit) : ''}</R></Table.Tr>)}
              <Table.Tr><Table.Td fw={700}>Total</Table.Td><Table.Td /><R b>{num(data.trialBalance.debit)}</R><R b>{num(data.trialBalance.credit)}</R></Table.Tr>
            </Table.Tbody>
          </Table></ScrollArea>
        </Card>
      </>}
    </Stack>
  );
}

// ------------------------------------------------------------------ P&L

function Pnl() {
  const [to, setTo] = useState(thisMonth());
  const [from, setFrom] = useState(prevMonth(thisMonth(), 5));
  const { data } = useQuery({ queryKey: ['pnl', from, to], queryFn: () => api('/reports/pnl', { query: { from, to } }), enabled: from <= to });
  return (
    <Stack>
      <Bar>
        <Group><TextInput type="month" label="From" value={from} max={to} onChange={(e) => setFrom(e.currentTarget.value)} /><TextInput type="month" label="To" value={to} max={thisMonth()} onChange={(e) => setTo(e.currentTarget.value)} /></Group>
        {data && <Csv name={`pnl-${from}-to-${to}`} rows={() => [
          ...data.revenue.map((r: any) => ({ Section: 'Revenue', Line: r.name, ...Object.fromEntries(data.months.map((m: string, i: number) => [m, r.values[i]])), Total: r.total })),
          { Section: 'Revenue', Line: 'Total revenue', ...Object.fromEntries(data.months.map((m: string, i: number) => [m, data.totals.revenue[i]])), Total: data.totals.revenueTotal },
          ...data.expenses.map((r: any) => ({ Section: 'Expenses', Line: r.name, ...Object.fromEntries(data.months.map((m: string, i: number) => [m, r.values[i]])), Total: r.total })),
          { Section: 'Expenses', Line: 'Total expenses', ...Object.fromEntries(data.months.map((m: string, i: number) => [m, data.totals.expenses[i]])), Total: data.totals.expensesTotal },
          { Section: '', Line: 'Net profit', ...Object.fromEntries(data.months.map((m: string, i: number) => [m, data.totals.net[i]])), Total: data.totals.netTotal },
        ]} />}
      </Bar>
      {data && <>
        <MonthTable months={data.months} sections={[
          { title: 'Revenue', rows: [...data.revenue.map((r: any) => ({ label: r.name, values: r.values, total: r.total })), { label: 'Total revenue', values: data.totals.revenue, total: data.totals.revenueTotal, bold: true }] },
          { title: 'Expenses', rows: [...data.expenses.map((r: any) => ({ label: r.name, values: r.values, total: r.total })), { label: 'Total expenses', values: data.totals.expenses, total: data.totals.expensesTotal, bold: true }] },
          { rows: [{ label: 'Net profit (loss)', values: data.totals.net, total: data.totals.netTotal, bold: true }] },
        ]} />
        <Text size="xs" c="dimmed">By posting date. Revenue is billed when water is delivered or sold (not when cash comes in). Deposits are not revenue: they are held for the customer. Store items paid with points are not revenue.</Text>
      </>}
    </Stack>
  );
}

// ------------------------------------------------------------------ cash flow

function CashFlow() {
  const [to, setTo] = useState(thisMonth());
  const { data } = useQuery({ queryKey: ['cashflow', to], queryFn: () => api('/reports/cashflow', { query: { to } }) });
  const sections = data ? ['Money in', 'Money out', 'Owner', 'Other'].map((s) => ({ s, rows: data.rows.filter((r: any) => r.section === s) })).filter((x) => x.rows.length) : [];
  return (
    <Stack>
      <Bar>
        <TextInput type="month" label="12 months ending" value={to} max={thisMonth()} onChange={(e) => setTo(e.currentTarget.value)} />
        {data && <Csv name={`cash-flow-to-${to}`} rows={() => [
          { Line: 'Opening cash', ...Object.fromEntries(data.months.map((m: string, i: number) => [m, data.opening[i]])) },
          ...data.rows.map((r: any) => ({ Line: `${r.section}: ${r.label}`, ...Object.fromEntries(data.months.map((m: string, i: number) => [m, r.values[i]])) })),
          { Line: 'Net change', ...Object.fromEntries(data.months.map((m: string, i: number) => [m, data.net[i]])) },
          { Line: 'Closing cash', ...Object.fromEntries(data.months.map((m: string, i: number) => [m, data.closing[i]])) },
        ]} />}
      </Bar>
      {data && <>
        <MonthTable months={data.months} sections={[
          { rows: [{ label: 'Opening cash, JazzCash and bank', values: data.opening, bold: true, color: 'inherit' }] },
          ...sections.map((x) => ({ title: x.s, rows: x.rows.map((r: any) => ({ label: r.label, values: r.values, total: r.total })) })),
          { rows: [{ label: 'Net change', values: data.net, total: data.net.reduce((s: number, v: number) => s + v, 0), bold: true }, { label: 'Closing cash, JazzCash and bank', values: data.closing, bold: true, color: 'inherit' }] },
        ]} />
        <Text size="xs" c="dimmed">All cash with people and branches, JazzCash and bank together, so handovers and transfers between them cancel out. Brackets = money out.</Text>
      </>}
    </Stack>
  );
}

// ------------------------------------------------------------------ water sold + meter

function Water() {
  const { me } = useAuth();
  const { from, to, picker } = usePeriod();
  const [group, setGroup] = useState('day');
  const [branch, setBranch] = useState<string | null>(null);
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<any[]>('/setup/branches') });
  const { data } = useQuery({ queryKey: ['water', from, to, group, branch], queryFn: () => api('/reports/water', { query: { from, to, group, branch } }) });
  const visibleBranches = (branches.data ?? []).filter((b) => me!.role === 'OWNER' || !b.isMaster);
  const t = data?.total;
  return (
    <Stack>
      <Bar>
        <Group align="end">{picker}<Select w={170} placeholder="All branches" clearable value={branch} onChange={setBranch} data={visibleBranches.map((b) => ({ value: b.id, label: b.name }))} /></Group>
        {data && <Csv name={`water-sold-${from}-to-${to}`} rows={() => data.periods.map((p: any) => ({ [group === 'month' ? 'Month' : 'Date']: p.period, '19L bottles': p.r19, '13L bottles': p.r13, 'Open water (L)': p.openL, 'Total litres': p.litres, 'Off-day charges': p.offday, Revenue: p.revenue }))} />}
      </Bar>
      {t && <SimpleGrid cols={{ base: 2, sm: 5 }}>
        <Stat label="19L bottles" value={num(t.r19)} /><Stat label="13L bottles" value={num(t.r13)} /><Stat label="Open water" value={num(t.openL) + ' L'} />
        <Stat label="Total litres" value={num(t.litres) + ' L'} /><Stat label="Revenue" value={pkr(t.revenue)} sub={t.offday ? `incl. off-day charges ${pkr(t.offday)}` : undefined} />
      </SimpleGrid>}
      {data && <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Card><Text fw={600} mb="xs">By channel</Text><Figures rows={data.channels.map((c: any) => ({ ...c, label: c.channel }))} /></Card>
        <Card><Text fw={600} mb="xs">By branch</Text><Figures rows={data.branches.map((c: any) => ({ ...c, label: c.branch }))} /></Card>
      </SimpleGrid>}
      {data && <Card>
        <Group justify="space-between" mb="xs"><Text fw={600}>{group === 'month' ? 'By month' : 'By day'}</Text><SegmentedControl size="xs" value={group} onChange={setGroup} data={[{ value: 'day', label: 'Days' }, { value: 'month', label: 'Months' }]} /></Group>
        {data.periods.length ? <Figures rows={data.periods.map((p: any) => ({ ...p, label: group === 'month' ? monthLabel(p.period) : dateLabel(p.period) }))} /> : <Empty>No sales in this period.</Empty>}
      </Card>}
      <Meter branches={visibleBranches} check={data?.meter ?? []} />
      <Text size="xs" c="dimmed">Deliveries are counted at the customer's service-area branch, counter sales at the branch, no-QR sales at the rider's branch. A no-QR sale's revenue shows once it is allocated to a customer.</Text>
    </Stack>
  );
}

function Figures({ rows }: { rows: { label: string; r19: number; r13: number; openL: number; litres: number; revenue: number }[] }) {
  return (
    <ScrollArea><Table striped verticalSpacing={4} miw={520}>
      <Table.Thead><Table.Tr><Table.Th></Table.Th><Table.Th ta="right">19L</Table.Th><Table.Th ta="right">13L</Table.Th><Table.Th ta="right">Open (L)</Table.Th><Table.Th ta="right">Litres</Table.Th><Table.Th ta="right">Revenue</Table.Th></Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((r) => <Table.Tr key={r.label}><Table.Td>{r.label}</Table.Td><R>{num(r.r19)}</R><R>{num(r.r13)}</R><R>{num(r.openL)}</R><R>{num(r.litres)}</R><R>{num(r.revenue)}</R></Table.Tr>)}</Table.Tbody>
    </Table></ScrollArea>
  );
}

function Meter({ branches, check }: { branches: any[]; check: any[] }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const withMeter = branches.filter((b) => b.hasMeter);
  const [branchId, setBranchId] = useState<string | null>(withMeter[0]?.id ?? null);
  const [date, setDate] = useState(todayPk());
  const [reading, setReading] = useState<number | ''>('');
  const list = useQuery({ queryKey: ['meter', branchId], queryFn: () => api<any[]>('/reports/meter', { query: { branch: branchId } }), enabled: !!branchId });
  const save = () => confirmAction('Save meter reading?', `${withMeter.find((b) => b.id === branchId)?.name} · ${dateLabel(date)} · ${num(Number(reading))} L`, 'Save', async () => {
    try { await api('/reports/meter', { body: { branchId, date, reading } }); ok('Reading saved.'); setReading(''); qc.invalidateQueries({ queryKey: ['meter'] }); qc.invalidateQueries({ queryKey: ['water'] }); } catch (e) { fail(e); }
  }, false);
  return (
    <Card>
      <Text fw={600}>Meter check (information only)</Text>
      <Text size="xs" c="dimmed" mb="sm">Litres on the meter between two readings vs litres sold at that branch. Flagged when the difference is above the branch's allowed loss.</Text>
      {check.length ? (
        <ScrollArea><Table striped verticalSpacing={4} miw={700} mb="md">
          <Table.Thead><Table.Tr><Table.Th>Branch</Table.Th><Table.Th>Between</Table.Th><Table.Th ta="right">Meter (L)</Table.Th><Table.Th ta="right">Sold (L)</Table.Th><Table.Th ta="right">Difference</Table.Th><Table.Th></Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>{check.map((c, i) => (
            <Table.Tr key={i}><Table.Td>{c.branch}</Table.Td><Table.Td>{dateLabel(c.from)} → {dateLabel(c.to)}</Table.Td><R>{num(c.metered)}</R><R>{num(c.sold)}</R><R>{signed(c.diff)} L · {c.pct}%</R>
              <Table.Td>{c.flagged ? <StatusBadge color="red">Above {c.allowedPct}%</StatusBadge> : <StatusBadge color="teal">Within {c.allowedPct}%</StatusBadge>}</Table.Td></Table.Tr>))}
          </Table.Tbody>
        </Table></ScrollArea>
      ) : <Text size="sm" c="dimmed" mb="md">Needs two readings at a branch; the second one in this period.</Text>}
      {withMeter.length > 0 && <Group align="end" wrap="wrap">
        <Select label="Branch" w={180} value={branchId} onChange={setBranchId} data={withMeter.map((b) => ({ value: b.id, label: b.name }))} />
        <TextInput type="date" label="Date" value={date} max={todayPk()} onChange={(e) => setDate(e.currentTarget.value)} disabled={me!.role === 'BRANCH_REP'} />
        <NumberInput label="Meter reading (L)" w={180} value={reading} min={0} thousandSeparator="," onChange={(v) => setReading(v === '' ? '' : Number(v))} />
        <Button disabled={!branchId || reading === ''} onClick={save}>Save</Button>
      </Group>}
      {(list.data ?? []).length > 0 && <Text size="xs" c="dimmed" mt="sm">Recent readings: {(list.data ?? []).slice(0, 6).map((r) => `${dateLabel(r.date)} ${num(r.reading)} L`).join(' · ')}</Text>}
    </Card>
  );
}

// ------------------------------------------------------------------ branches & areas

function Branches() {
  const { from, to, picker } = usePeriod();
  const { data } = useQuery({ queryKey: ['rep-branches', from, to], queryFn: () => api('/reports/branches', { query: { from, to } }) });
  return (
    <Stack>
      <Bar>{picker}{data && <Csv name={`branches-${from}-to-${to}`} rows={() => data.rows.map((b: any) => ({ Branch: b.name, '19L': b.r19, '13L': b.r13, 'Open water (L)': b.openL, Litres: b.litres, Revenue: b.revenue, Expenses: b.expenses, 'Cash held now': b.cashNow, Customers: b.customers, 'Bottles with customers': b.bottlesWithCustomers }))} />}</Bar>
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        {(data?.rows ?? []).map((b: any) => (
          <Card key={b.id}>
            <Group justify="space-between" mb="xs"><Text fw={700}>{b.name}</Text>{b.isMaster && <StatusBadge color="gray">Owner only</StatusBadge>}</Group>
            <SimpleGrid cols={3} spacing="xs" mb="sm">
              <div><Text size="xs" c="dimmed">Revenue</Text><Text fw={600}>{pkr(b.revenue)}</Text></div>
              <div><Text size="xs" c="dimmed">Expenses</Text><Text fw={600}>{pkr(b.expenses)}</Text></div>
              <div><Text size="xs" c="dimmed">Litres</Text><Text fw={600}>{num(b.litres)} L</Text></div>
              <div><Text size="xs" c="dimmed">Cash held now</Text><Text fw={600}>{pkr(b.cashNow)}</Text></div>
              <div><Text size="xs" c="dimmed">Active customers</Text><Text fw={600}>{num(b.customers)}</Text></div>
              <div><Text size="xs" c="dimmed">Bottles with customers</Text><Text fw={600}>{num(b.bottlesWithCustomers)}</Text></div>
            </SimpleGrid>
            <Figures rows={b.channels.filter((c: any) => c.litres || c.revenue).map((c: any) => ({ ...c, label: c.channel }))} />
          </Card>))}
      </SimpleGrid>
    </Stack>
  );
}

function Areas() {
  const { from, to, picker } = usePeriod();
  const { data } = useQuery({ queryKey: ['rep-areas', from, to], queryFn: () => api('/reports/areas', { query: { from, to } }) });
  const cols = [
    { header: 'Area', accessorKey: 'name', cell: (c: any) => <><Text size="sm" fw={600}>{c.row.original.name}</Text><Text size="xs" c="dimmed">{c.row.original.branch} · {c.row.original.days || 'no days'}</Text></> },
    { header: 'Rider', accessorKey: 'rider' },
    { header: 'Customers', accessorKey: 'customers' },
    { header: 'New', accessorKey: 'newCustomers' },
    { header: '19L sold', accessorKey: 'r19' },
    { header: 'Litres', accessorKey: 'litres', cell: (c: any) => num(c.getValue()) },
    { header: 'Revenue', accessorKey: 'revenue', cell: (c: any) => num(c.getValue()) },
    { header: 'Not delivered', accessorKey: 'notDelivered' },
    { header: 'Bottles out', accessorKey: 'bottlesWithCustomers' },
    { header: 'Water owed', accessorKey: 'owed', cell: (c: any) => num(c.getValue()) },
    { header: 'Deposit due', accessorKey: 'depositDue', cell: (c: any) => num(c.getValue()) },
  ];
  return (
    <Stack>
      <Bar>{picker}{data && <Csv name={`service-areas-${from}-to-${to}`} rows={() => data.rows.map((a: any) => ({ Area: a.name, Branch: a.branch, Rider: a.rider ?? '', Days: a.days, Customers: a.customers, New: a.newCustomers, '19L sold': a.r19, '13L sold': a.r13, Litres: a.litres, Revenue: a.revenue, 'Not delivered': a.notDelivered, 'Bottles with customers': a.bottlesWithCustomers, 'Water owed': a.owed, Advances: a.advances, 'Deposit due': a.depositDue }))} />}</Bar>
      <Card><DataTable data={data?.rows ?? []} columns={cols} search={false} /></Card>
      <Text size="xs" c="dimmed">Sales, litres and not-delivered visits are for the period; customers, bottles and balances are as of now.</Text>
    </Stack>
  );
}

// ------------------------------------------------------------------ customer balances

function Balances() {
  const nav = useNavigate();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const [area, setArea] = useState<string | null>(null);
  const [show, setShow] = useState('owing');
  const { data } = useQuery({ queryKey: ['balances', area], queryFn: () => api('/reports/balances', { query: { area } }) });
  const rows = (data?.rows ?? []).filter((r: any) => show === 'all' || (show === 'owing' ? r.totalToPay > 0 : show === 'over' ? r.overLimit : r.water < 0 || r.depositDue < 0));
  const t = data?.totals;
  const cols = [
    { header: 'Customer', accessorKey: 'name', cell: (c: any) => <><Text size="sm" fw={600}>{c.row.original.name} · {c.row.original.number}</Text><Text size="xs" c="dimmed">{c.row.original.phone} · {c.row.original.area ?? 'no area'}{c.row.original.status !== 'ACTIVE' ? ' · ' + c.row.original.status.toLowerCase().replace('_', ' ') : ''}</Text></> },
    { header: 'Water bill', accessorKey: 'water', cell: (c: any) => <Text size="sm" c={c.getValue() > 0 ? 'red.7' : c.getValue() < 0 ? 'teal.7' : undefined}>{c.getValue() > 0 ? num(c.getValue()) : c.getValue() < 0 ? 'Advance ' + num(-c.getValue()) : '–'}</Text> },
    { header: 'Bottles', accessorKey: 'bottles' },
    { header: 'Deposit due', accessorKey: 'depositDue', cell: (c: any) => <Text size="sm" c={c.getValue() > 0 ? 'red.7' : c.getValue() < 0 ? 'teal.7' : undefined}>{c.getValue() > 0 ? num(c.getValue()) : c.getValue() < 0 ? 'Refundable ' + num(-c.getValue()) : '–'}</Text> },
    { header: 'Total to pay', accessorKey: 'totalToPay', cell: (c: any) => <Text size="sm" fw={600}>{num(c.getValue())}</Text> },
    { header: 'Credit limit', accessorKey: 'creditLimit', cell: (c: any) => <>{num(c.getValue())}{c.row.original.overLimit && <Badge ml={6} size="xs" color="red" variant="light">Over</Badge>}</> },
    { header: 'Last payment', accessorKey: 'lastPayment', cell: (c: any) => c.getValue() ? <>{dateLabel(c.getValue())}<Text size="xs" c={c.row.original.daysSincePayment > 30 ? 'red.7' : 'dimmed'}>{c.row.original.daysSincePayment} days ago</Text></> : <Text size="xs" c="dimmed">Never</Text> },
  ];
  return (
    <Stack>
      {t && <SimpleGrid cols={{ base: 2, sm: 4 }}>
        <Stat label="Water bills owed" value={pkr(t.owed)} sub={`Advances held ${pkr(t.advances)}`} color="red" />
        <Stat label="Deposits due" value={pkr(t.depositDue)} sub={`Refundable ${pkr(t.depositRefundable)}`} />
        <Stat label="Deposits held" value={pkr(t.depositPaid)} sub={`${num(t.bottles)} bottles with customers`} />
        <Stat label="Over credit limit" value={num(t.overLimit)} color={t.overLimit ? 'red' : undefined} />
      </SimpleGrid>}
      <Bar>
        <Group><Select w={200} placeholder="All service areas" clearable value={area} onChange={setArea} data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
          <SegmentedControl value={show} onChange={setShow} data={[{ value: 'owing', label: 'Owing' }, { value: 'over', label: 'Over limit' }, { value: 'credit', label: 'In credit' }, { value: 'all', label: 'All' }]} /></Group>
        <Csv name={`customer-balances-${todayPk()}`} rows={() => rows.map((r: any) => ({ Number: r.number, Name: r.name, Mobile: r.phone, Area: r.area ?? '', Status: r.status, 'Water bill (owed + / advance -)': r.water, Bottles: r.bottles, 'Deposit needed': r.depositNeeded, 'Deposit paid': r.depositPaid, 'Deposit due': r.depositDue, 'Total to pay': r.totalToPay, 'Credit limit': r.creditLimit, 'Over limit': r.overLimit ? 'Yes' : '', 'Last payment': r.lastPayment ?? '' }))} />
      </Bar>
      <Card><DataTable data={rows} columns={cols} onRow={(r: any) => nav('/customers/' + r.id)} /></Card>
    </Stack>
  );
}

// ------------------------------------------------------------------ segments

const SEG_COLOR: Record<string, string> = { New: 'blue', Heavy: 'teal', Regular: 'green', Occasional: 'gray', Slipping: 'orange', Lost: 'red' };

function Segments({ owner }: { owner: boolean }) {
  const nav = useNavigate();
  const [asOf, setAsOf] = useState(todayPk());
  const [seg, setSeg] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const { data } = useQuery({ queryKey: ['segments', asOf], queryFn: () => api('/reports/segments', { query: { asOf } }) });
  const rows = (data?.rows ?? []).filter((r: any) => !seg || r.segment === seg);
  const cols = [
    { header: 'Customer', accessorKey: 'name', cell: (c: any) => <><Text size="sm" fw={600}>{c.row.original.name} · {c.row.original.number}</Text><Text size="xs" c="dimmed">{c.row.original.phone} · {c.row.original.area ?? 'no area'}</Text></> },
    { header: 'Segment', accessorKey: 'segment', cell: (c: any) => <Text size="sm" fw={600} c={SEG_COLOR[c.getValue()] + '.7'}>{c.getValue()}</Text> },
    { header: 'Why', accessorKey: 'why' },
    { header: 'Bottles a month (90 days)', accessorKey: 'perMonth' },
    { header: 'Last 30 days', accessorKey: 'last30' },
    { header: 'Last purchase', accessorKey: 'lastPurchase', cell: (c: any) => (c.getValue() ? dateLabel(c.getValue()) : '–') },
    { header: 'Customer since', accessorKey: 'opened', cell: (c: any) => dateLabel(c.getValue()) },
  ];
  return (
    <Stack>
      <SimpleGrid cols={{ base: 3, sm: 6 }}>
        {['New', 'Heavy', 'Regular', 'Occasional', 'Slipping', 'Lost'].map((s) => (
          <Card key={s} p="sm"><div style={{ cursor: 'pointer' }} onClick={() => setSeg(seg === s ? null : s)}>
            <Text size="sm" c={SEG_COLOR[s] + '.7'} fw={seg === s ? 700 : 500}>{s}</Text><Text fw={700} fz={22}>{num(data?.counts?.[s] ?? 0)}</Text>
          </div></Card>))}
      </SimpleGrid>
      <Bar>
        <Group><TextInput type="date" label="As of" value={asOf} max={todayPk()} onChange={(e) => setAsOf(e.currentTarget.value)} />{seg && <Button variant="subtle" mt={24} onClick={() => setSeg(null)}>Show all segments</Button>}</Group>
        <Group>{owner && <Button variant="default" onClick={() => setEdit(!edit)}>{edit ? 'Close rules' : 'Segment rules'}</Button>}
          <Csv name={`segments-${asOf}`} rows={() => rows.map((r: any) => ({ Number: r.number, Name: r.name, Mobile: r.phone, Area: r.area ?? '', Segment: r.segment, Why: r.why, 'Bottles a month': r.perMonth, 'Last 30 days': r.last30, 'Last purchase': r.lastPurchase ?? '', 'Customer since': r.opened }))} /></Group>
      </Bar>
      {edit && data && <SegmentRules current={data.settings} done={() => setEdit(false)} />}
      {!edit && data && <Text size="xs" c="dimmed">New: customer for under {data.settings.newDays} days · Lost: no purchase for {data.settings.lostDays}+ days · Slipping: no purchase for {data.settings.slippingDays}+ days, or the last 30 days under {data.settings.dropPct}% of their usual · Heavy: {data.settings.heavyPerMonth}+ bottles a month · Regular: {data.settings.regularPerMonth}+ · Occasional: fewer.</Text>}
      <Card><DataTable data={rows} columns={cols} onRow={(r: any) => nav('/customers/' + r.id)} /></Card>
    </Stack>
  );
}

function SegmentRules({ current, done }: { current: Record<string, number>; done: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState<Record<string, number>>(current);
  const f = (k: string, label: string, suffix: string) => <NumberInput label={label} rightSection={<Text size="xs" c="dimmed" pr={8}>{suffix}</Text>} rightSectionWidth={70} value={v[k]} min={0} onChange={(x) => setV({ ...v, [k]: Number(x) || 0 })} />;
  return (
    <Card>
      <Text fw={600} mb="xs">Segment rules</Text>
      <SimpleGrid cols={{ base: 2, sm: 3 }}>
        {f('newDays', 'New: customer for fewer than', 'days')}
        {f('slippingDays', 'Slipping: no purchase for', 'days')}
        {f('lostDays', 'Lost: no purchase for', 'days')}
        {f('dropPct', 'Slipping: last 30 days below', '% usual')}
        {f('heavyPerMonth', 'Heavy: at least', 'a month')}
        {f('regularPerMonth', 'Regular: at least', 'a month')}
      </SimpleGrid>
      <Group mt="md"><Button onClick={async () => { try { await api('/reports/segments/settings', { method: 'PUT', body: v }); ok('Segment rules saved.'); qc.invalidateQueries({ queryKey: ['segments'] }); done(); } catch (e) { fail(e); } }}>Save</Button><Button variant="default" onClick={done}>Back</Button></Group>
    </Card>
  );
}
