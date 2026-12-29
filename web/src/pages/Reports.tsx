import { useState } from 'react';
import { Alert, Anchor, Badge, Button, Group, NumberInput, ScrollArea, Select, SegmentedControl, SimpleGrid, Stack, Table, Tabs, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { addDays, dateLabel, dayLabel, depositText, lastDay, monthLabel, num, pkr, prevMonth, signed, thisMonth, todayPk } from '../format';
import { Actions, Bar, Card, Csv, CustomerLink, DataTable, Empty, Page, R, Stat, StatusBadge, Th, fail, ok } from '../components/ui';
import { CashFlow, ProfitLoss } from './Finance';
import Litres from './Litres';

const TABS = [
  { value: 'month-end', label: 'Month-end' },
  { value: 'cashflow', label: 'Cash flow' },
  { value: 'pnl', label: 'Profit & loss' },
  { value: 'water', label: 'Litres sold' },
  { value: 'branches', label: 'Branches' },
  { value: 'areas', label: 'Service areas' },
  { value: 'balances', label: 'Customer balances' },
  { value: 'segments', label: 'Customer segments' },
  { value: 'plan', label: 'Delivery plan' },
  { value: 'deactivated', label: 'Deactivated customers' },
];

/** Reports by posting date (Pakistan dates). */
export default function Reports() {
  const { me } = useAuth();
  const owner = me!.role === 'OWNER';
  const tabs = TABS;
  const { tab } = useParams();
  const nav = useNavigate();
  const cur = tabs.find((t) => t.value === tab)?.value ?? tabs[0].value;
  return (
    <Page title="Reports">
      <Tabs value={cur} onChange={(v) => nav('/reports/' + v)} keepMounted={false}>
        <Tabs.List>{tabs.map((t) => <Tabs.Tab key={t.value} value={t.value}>{t.label}</Tabs.Tab>)}</Tabs.List>
        <Tabs.Panel value="month-end" pt="md"><MonthEnd /></Tabs.Panel>
        <Tabs.Panel value="cashflow" pt="md"><CashFlow /></Tabs.Panel>
        <Tabs.Panel value="pnl" pt="md"><ProfitLoss /></Tabs.Panel>
        <Tabs.Panel value="water" pt="md"><Litres /></Tabs.Panel>
        <Tabs.Panel value="branches" pt="md"><Branches /></Tabs.Panel>
        <Tabs.Panel value="areas" pt="md"><Areas /></Tabs.Panel>
        <Tabs.Panel value="balances" pt="md"><Balances /></Tabs.Panel>
        <Tabs.Panel value="plan" pt="md"><DeliveryPlan /></Tabs.Panel>
        <Tabs.Panel value="deactivated" pt="md"><Deactivated /></Tabs.Panel>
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
        <Card flush>
          <Table>
            <Table.Tbody>
              {data.checks.map((c: any) => (
                <Table.Tr key={c.key}>
                  <Table.Td w={48} ta="center"><Text fw={700} c={c.count ? (c.blocking ? 'red.7' : 'yellow.8') : 'green'}>{c.count ? c.count : '✓'}</Text></Table.Td>
                  <Table.Td><Text size="sm">{c.label}</Text>{c.detail && c.count > 0 && <Text size="xs" c="dimmed">{c.detail}</Text>}</Table.Td>
                  <Table.Td><Text size="xs" c="dimmed">{c.blocking ? 'Must clear' : 'For information'}</Text></Table.Td>
                  <Table.Td ta="right">{c.link && c.count > 0 && <Button component={Link} to={c.link} size="xs" variant="outline">Open</Button>}{c.key === 'closes' && c.count > 0 && <Button component={Link} to="/day-close" size="xs" variant="outline">Open</Button>}</Table.Td>
                </Table.Tr>))}
            </Table.Tbody>
          </Table>
        </Card>
        {data.openDays.length > 0 && <Card><Text fw={600} mb={4}>Days not closed</Text>{data.openDays.map((o: any) => <Text key={o.role} size="sm">{o.name}: {o.dates.map((d: string, i: number) => <span key={d}>{i > 0 && ', '}<Anchor component={Link} to={'/day-close?date=' + d} size="sm">{dateLabel(d)}</Anchor></span>)}</Text>)}</Card>}
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <Stat label="Revenue" value={pkr(data.pnl.totals.revenueTotal)} />
          <Stat label="Expenses" value={pkr(data.pnl.totals.expensesTotal)} />
          <Stat label={data.pnl.totals.netTotal < 0 ? 'Net loss' : 'Net profit'} value={pkr(data.pnl.totals.netTotal)} color={data.pnl.totals.netTotal < 0 ? 'red' : 'green'} />
        </SimpleGrid>
        <Card flush>
          <Group className="cb-card-head" justify="space-between"><Text fw={600} fz={15}>Trial balance at {dateLabel(data.end)}</Text><StatusBadge color={data.trialBalance.balanced ? 'teal' : 'red'}>{data.trialBalance.balanced ? 'Balanced' : 'Not balanced'}</StatusBadge></Group>
          <ScrollArea><Table verticalSpacing={4} miw={520}>
            <Table.Thead><Table.Tr><Table.Th>Account</Table.Th><Table.Th>Type</Table.Th><Table.Th ta="right">Debit</Table.Th><Table.Th ta="right">Credit</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {data.trialBalance.lines.map((l: any) => <Table.Tr key={l.code}><Table.Td>{l.name}</Table.Td><Table.Td><Text size="xs" c="dimmed">{l.type.toLowerCase()}</Text></Table.Td><R>{l.debit ? num(l.debit) : ''}</R><R>{l.credit ? num(l.credit) : ''}</R></Table.Tr>)}
              <Table.Tr className="cb-total"><Table.Td fw={700}>Total</Table.Td><Table.Td /><R b>{num(data.trialBalance.debit)}</R><R b>{num(data.trialBalance.credit)}</R></Table.Tr>
            </Table.Tbody>
          </Table></ScrollArea>
        </Card>
      </>}
    </Stack>
  );
}

function Figures({ rows }: { rows: { label: string; r19: number; r13: number; openL: number; litres: number; revenue: number }[] }) {
  return (
    <ScrollArea><Table verticalSpacing={4} miw={520}>
      <Table.Thead><Table.Tr><Table.Th></Table.Th><Table.Th ta="right">19L</Table.Th><Table.Th ta="right">13L</Table.Th><Table.Th ta="right">Open (L)</Table.Th><Table.Th ta="right">Litres</Table.Th><Table.Th ta="right">Revenue</Table.Th></Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((r) => <Table.Tr key={r.label}><Table.Td>{r.label}</Table.Td><R>{num(r.r19)}</R><R>{num(r.r13)}</R><R>{num(r.openL)}</R><R>{num(r.litres)}</R><R>{num(r.revenue)}</R></Table.Tr>)}</Table.Tbody>
    </Table></ScrollArea>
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
            <Group justify="space-between" mb="xs"><Text fw={700}>{b.name}</Text>{b.isMaster && <StatusBadge color="gray">Master</StatusBadge>}</Group>
            <SimpleGrid cols={3} spacing="xs" mb="sm">
              <div className="cb-soft"><Text size="xs" c="dimmed">Revenue</Text><Text fw={600}>{pkr(b.revenue)}</Text></div>
              <div className="cb-soft"><Text size="xs" c="dimmed">Expenses</Text><Text fw={600}>{pkr(b.expenses)}</Text></div>
              <div className="cb-soft"><Text size="xs" c="dimmed">Litres</Text><Text fw={600}>{num(b.litres)} L</Text></div>
              <div className="cb-soft"><Text size="xs" c="dimmed">Cash held now</Text><Text fw={600}>{pkr(b.cashNow)}</Text></div>
              <div className="cb-soft"><Text size="xs" c="dimmed">Active customers</Text><Text fw={600}>{num(b.customers)}</Text></div>
              <div className="cb-soft"><Text size="xs" c="dimmed">Bottles with customers</Text><Text fw={600}>{num(b.bottlesWithCustomers)}</Text></div>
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
      <DataTable data={data?.rows ?? []} columns={cols} search={false} />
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
    { header: 'Water bill', accessorKey: 'water', cell: (c: any) => <Text size="sm" c={c.getValue() > 0 ? 'red.7' : c.getValue() < 0 ? 'green' : undefined}>{c.getValue() > 0 ? num(c.getValue()) : c.getValue() < 0 ? 'Advance ' + num(-c.getValue()) : '–'}</Text> },
    { header: 'Bottles', accessorKey: 'bottles' },
    { header: 'Deposit due', accessorKey: 'depositDue', cell: (c: any) => <Text size="sm" c={c.getValue() > 0 ? 'red.7' : c.getValue() < 0 ? 'green' : undefined}>{c.getValue() > 0 ? num(c.getValue()) : c.getValue() < 0 ? 'Refundable ' + num(-c.getValue()) : '–'}</Text> },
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
      <DataTable data={rows} columns={cols} onRow={(r: any) => nav('/customers/' + r.id)} />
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
          <button type="button" key={s} className="cb-card cb-stat cb-pick" data-pad="sm" aria-pressed={seg === s} onClick={() => setSeg(seg === s ? null : s)}>
            <Text span size="sm" c={SEG_COLOR[s] + '.7'} fw={seg === s ? 700 : 600}>{s}</Text><span className="cb-stat-value">{num(data?.counts?.[s] ?? 0)}</span>
          </button>))}
      </SimpleGrid>
      <Bar>
        <Group align="flex-end"><TextInput type="date" label="As of" value={asOf} max={todayPk()} onChange={(e) => setAsOf(e.currentTarget.value)} /></Group>
        <Group justify="flex-end">{seg && <Button variant="default" onClick={() => setSeg(null)}>Show all segments</Button>}{owner && <Button variant="outline" onClick={() => setEdit(!edit)}>{edit ? 'Close rules' : 'Segment rules'}</Button>}
          <Csv name={`segments-${asOf}`} rows={() => rows.map((r: any) => ({ Number: r.number, Name: r.name, Mobile: r.phone, Area: r.area ?? '', Segment: r.segment, Why: r.why, 'Bottles a month': r.perMonth, 'Last 30 days': r.last30, 'Last purchase': r.lastPurchase ?? '', 'Customer since': r.opened }))} /></Group>
      </Bar>
      {edit && data && <SegmentRules current={data.settings} done={() => setEdit(false)} />}
      {!edit && data && <Text size="xs" c="dimmed">New: customer for under {data.settings.newDays} days · Lost: no purchase for {data.settings.lostDays}+ days · Slipping: no purchase for {data.settings.slippingDays}+ days, or the last 30 days under {data.settings.dropPct}% of their usual · Heavy: {data.settings.heavyPerMonth}+ bottles a month · Regular: {data.settings.regularPerMonth}+ · Occasional: fewer.</Text>}
      <DataTable data={rows} columns={cols} onRow={(r: any) => nav('/customers/' + r.id)} />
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
      <Actions mt="md"><Button variant="default" onClick={done}>Back</Button><Button onClick={async () => { try { await api('/reports/segments/settings', { method: 'PUT', body: v }); ok('Segment rules saved.'); qc.invalidateQueries({ queryKey: ['segments'] }); done(); } catch (e) { fail(e); } }}>Save</Button></Actions>
    </Card>
  );
}

// ------------------------------------------------------------------ delivery plan

/** The round for a day, per service area and rider, ready to print. */
function DeliveryPlan() {
  const [date, setDate] = useState(addDays(todayPk(), 1));
  const [area, setArea] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['plan', date], queryFn: () => api('/reports/delivery-plan', { query: { date } }), enabled: !!date });
  const areas: any[] = (data?.areas ?? []).filter((a: any) => !area || a.id === area), stops = areas.reduce((s, a) => s + a.stops.length, 0), bottles = areas.reduce((s, a) => s + a.stops.reduce((n: number, c: any) => n + (c.booked || c.usual || 0), 0), 0);
  return (
    <Stack>
      <Group className="cb-bar no-print" justify="space-between" align="flex-end">
        <Group align="flex-end"><TextInput type="date" label="Delivery day" value={date} onChange={(e) => setDate(e.currentTarget.value)} /><Select label="Service area" placeholder="All" clearable w={220} value={area} onChange={setArea} data={(data?.areas ?? []).map((a: any) => ({ value: a.id, label: a.name }))} /></Group>
        <Group justify="flex-end"><Csv name={`delivery-plan-${date}`} rows={() => areas.flatMap((a) => a.stops.map((c: any, i: number) => ({ Area: a.name, Rider: a.rider ?? '', '#': i + 1, Customer: c.name, Number: c.number, Address: c.address ?? '', Phone: c.phone, 'Usual 19L': c.usual ?? '', 'Booked 19L': c.booked ?? '', 'Due PKR': c.due })))} /><Button disabled={!stops} onClick={() => window.print()}>Print</Button></Group>
      </Group>
      <Text fw={600}>{date ? dayLabel(date) : ''} · {stops} stop{stops === 1 ? '' : 's'} · about {num(bottles)} bottles</Text>
      {areas.map((a) => <Card key={a.id} flush><div className="cb-card-head keep-together">
        <Text fw={700}>{a.name} · {a.rider ? 'Rider ' + a.rider : 'No rider'}</Text><Text size="xs" c="dimmed">{a.branch ? a.branch + ' · ' : ''}{a.stops.length} stop{a.stops.length === 1 ? '' : 's'}</Text></div>
        <ScrollArea><Table miw={680}>
          <Table.Thead><Table.Tr><Th>#</Th><Th>Customer</Th><Th>Address</Th><Th>Phone</Th><Th right>Usual 19L</Th><Th right>Due (PKR)</Th></Table.Tr></Table.Thead>
          <Table.Tbody>{a.stops.map((c: any, i: number) => <Table.Tr key={c.id}><Table.Td>{i + 1}</Table.Td><Table.Td><CustomerLink c={c} /></Table.Td><Table.Td>{c.address || '–'}</Table.Td><Table.Td style={{ whiteSpace: 'nowrap' }}>{c.phone}</Table.Td><R>{c.usual || '–'}{c.booked ? <Text size="xs" c="orange.8">booked {c.booked}</Text> : null}</R><R>{c.due > 0 ? num(c.due) : '–'}</R></Table.Tr>)}</Table.Tbody>
        </Table></ScrollArea>
      </Card>)}
      {data && !stops && <Empty>No deliveries planned for this day.</Empty>}
    </Stack>
  );
}

// ------------------------------------------------------------------ deactivated customers

function Deactivated() {
  const nav = useNavigate();
  const { data = [] } = useQuery({ queryKey: ['deactivated'], queryFn: () => api<any[]>('/reports/deactivated') });
  const held = data.reduce((s, c) => s + c.bottles, 0), owed = data.reduce((s, c) => s + Math.max(0, c.water), 0);
  return (
    <Stack>
      <Bar><Text fw={600}>{num(data.length)} deactivated · {num(held)} bottles still with them · water owed {pkr(owed)}</Text>
        <Csv name={`deactivated-customers-${todayPk()}`} rows={() => data.map((c) => ({ Customer: c.name, Number: c.number, Phone: c.phone, Area: c.area ?? '', '19L on rent': c.bottles, 'Water balance': c.water, 'Deposit (due + / refundable -)': c.depositDue, Balance: c.balance, Deactivated: c.deactivatedOn ?? '', By: c.by ?? '', Reason: c.reason ?? '' }))} /></Bar>
      <DataTable data={data} empty="No deactivated customers." onRow={(c: any) => nav('/customers/' + c.id)} columns={[
        { header: 'Customer', accessorKey: 'name', cell: (c) => <><Text size="sm" fw={600}>{c.getValue()}</Text><Text size="xs" c="dimmed">{c.row.original.number}</Text></> },
        { header: 'Phone', accessorKey: 'phone' }, { header: 'Area', accessorKey: 'area', cell: (c) => c.getValue() ?? '–' }, { header: '19L on rent', accessorKey: 'bottles' },
        { header: 'Balance (PKR)', accessorKey: 'balance', cell: (c) => <><Text size="sm" c={c.getValue() > 0 ? 'red.7' : undefined}>{signed(c.getValue())}</Text><Text size="xs" c="dimmed">Water {signed(c.row.original.water)} · deposit {depositText(c.row.original.depositDue).toLowerCase()}</Text></> },
        { header: 'Deactivated', accessorKey: 'deactivatedOn', cell: (c) => <>{c.getValue() ? dateLabel(c.getValue()) : 'Not recorded'}<Text size="xs" c="dimmed">{[c.row.original.by, c.row.original.reason].filter(Boolean).join(' · ')}</Text></> },
      ]} />
    </Stack>
  );
}
