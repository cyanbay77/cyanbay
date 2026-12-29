import { useMemo, useState } from 'react';
import { Button, Group, NumberInput, ScrollArea, SegmentedControl, Select, SimpleGrid, Stack, Table, Text, TextInput, Tooltip } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { addDays, dateLabel, dayLabel, monthLabel, num, pkr, prevMonth, signed, thisMonth, todayPk } from '../format';
import { Actions, Bar, Card, Csv, Empty, Filter, FromTo, R, Stat, StatusBadge, Th, TreeRow, TreeTable, confirmAction, fail, ok } from '../components/ui';

const monday = (d: string) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const VIEWS = { day: (d: string) => d, week: monday, month: (d: string) => d.slice(0, 7) };
type View = keyof typeof VIEWS;
const label = (v: View, k: string) => (v === 'month' ? monthLabel(k) : v === 'week' ? 'Week of ' + dayLabel(k).slice(5) : dayLabel(k));
const before = (v: View, k: string) => (v === 'month' ? prevMonth(k) : addDays(k, v === 'week' ? -7 : -1));
const compact = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
type Row = { date: string; branchId: string | null; areaId: string | null; productId: string; litres: number; sales: number };

/** Litres sold by day, week or month, and what was sold against what the branch's water meter shows. */
export default function Litres() {
  const [from, setFrom] = useState(prevMonth(thisMonth(), 5) + '-01');
  const [to, setTo] = useState(todayPk());
  const [view, setView] = useState<View>('day');
  const [marks, setMarks] = useState('litres');
  const [f, setF] = useState({ branch: [] as string[], area: [] as string[], product: [] as string[] });
  const { data } = useQuery({ queryKey: ['litres', from, to], queryFn: () => api('/reports/litres', { query: { from, to } }), enabled: !!from && !!to && from <= to });
  const rows: Row[] = useMemo(() => (data?.rows ?? []).filter((r: Row) => (!f.branch.length || f.branch.includes(r.branchId ?? '')) && (!f.area.length || f.area.includes(r.areaId ?? '')) && (!f.product.length || f.product.includes(r.productId))), [data, f]);
  const products: any[] = (data?.products ?? []).filter((p: any) => !f.product.length || f.product.includes(p.id));
  const total = rows.reduce((s, r) => ({ litres: s.litres + r.litres, sales: s.sales + r.sales }), { litres: 0, sales: 0 });

  const bars = useMemo(() => {
    const by = new Map<string, { litres: number; sales: number }>();
    for (const r of rows) { const k = VIEWS[view](r.date), x = by.get(k) ?? { litres: 0, sales: 0 }; by.set(k, { litres: x.litres + r.litres, sales: x.sales + r.sales }); }
    const first = VIEWS[view](rows.length ? rows[rows.length - 1].date : to), out: { key: string; litres: number; sales: number }[] = [];
    for (let k = VIEWS[view](to); out.length < 31 && k >= first; k = before(view, k)) out.unshift({ key: k, ...(by.get(k) ?? { litres: 0, sales: 0 }) });
    return out;
  }, [rows, view, to]);

  const tree = useMemo(() => {
    const node = (id: string, text: string, rs: Row[], children?: TreeRow[]): TreeRow => ({ id, label: text, values: [...products.map((p) => num(rs.reduce((s, r) => s + (r.productId === p.id ? r.litres : 0), 0))), <b key="l">{num(rs.reduce((s, r) => s + r.litres, 0))}</b>, num(rs.reduce((s, r) => s + r.sales, 0))], children });
    const group = (rs: Row[], key: (r: Row) => string) => { const m = new Map<string, Row[]>(); for (const r of rs) (m.get(key(r)) ?? m.set(key(r), []).get(key(r))!).push(r); return [...m].sort((a, b) => b[0].localeCompare(a[0])); };
    return group(rows, (r) => r.date.slice(0, 7)).map(([m, a]) => node(m, monthLabel(m), a, group(a, (r) => monday(r.date)).map(([w, b]) => {
      const days = group(b, (r) => r.date);
      return node(m + w, days.length === 1 ? dayLabel(days[0][0]) : `${dayLabel(days[days.length - 1][0])} – ${dayLabel(days[0][0])}`, b, days.map(([d, c]) => node(d, dayLabel(d), c)));
    })));
  }, [rows, products.length]); // eslint-disable-line
  const name = (list: any[] | undefined, id: string | null) => list?.find((x) => x.id === id)?.name ?? '';
  return (
    <Stack>
      <Card p="sm"><Group align="flex-end" wrap="wrap">
        <FromTo {...{ from, to, setFrom, setTo }} />
        <div><span className="cb-label">View</span><SegmentedControl value={view} onChange={(v) => setView(v as View)} data={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} /></div>
        <Filter label="Branch" data={(data?.branches ?? []).map((b: any) => ({ value: b.id, label: b.name }))} value={f.branch} onChange={(v) => setF({ ...f, branch: v })} />
        <Filter label="Service area" data={[...(data?.areas ?? []).map((x: any) => ({ value: x.id, label: x.name })), { value: 'COUNTER', label: 'Counter (walk-in)' }]} value={f.area} onChange={(v) => setF({ ...f, area: v })} />
        <Filter label="Bottle type" data={(data?.products ?? []).map((p: any) => ({ value: p.id, label: p.name }))} value={f.product} onChange={(v) => setF({ ...f, product: v })} />
        <div><span className="cb-label">Chart labels</span><SegmentedControl value={marks} onChange={setMarks} data={[{ value: 'litres', label: 'Litres' }, { value: 'both', label: 'Dates and litres' }]} /></div>
        <Actions>{(f.branch.length || f.area.length || f.product.length) > 0 && <Button variant="subtle" onClick={() => setF({ branch: [], area: [], product: [] })}>Clear filters</Button>}
          <Csv name={`litres-sold-${from}-to-${to}`} rows={() => rows.map((r) => ({ Date: r.date, Branch: name(data?.branches, r.branchId), 'Service area': r.areaId === 'COUNTER' ? 'Counter (walk-in)' : name(data?.areas, r.areaId), 'Bottle type': name(data?.products, r.productId), Litres: r.litres, 'Sales PKR': r.sales }))} />
        </Actions>
      </Group></Card>
      <SimpleGrid cols={{ base: 1, xs: 2 }}><Stat look="small" label="Litres" value={num(total.litres) + ' L'} /><Stat look="small" label="Sales" value={pkr(total.sales)} sub="A no-QR sale's amount shows once it is allocated to a customer." /></SimpleGrid>
      <Card>
        <Text fw={600} mb="sm">Litres sold per {view}{bars.length === 31 ? ` · last 31 ${view}s` : ''}</Text>
        {rows.length ? <Bars data={bars} view={view} dates={marks === 'both'} /> : <Empty>No sales in this period.</Empty>}
      </Card>
      {rows.length > 0 && <TreeTable head={<Text fw={600} fz={15}>Breakdown (litres)</Text>} first="Month › week › day" columns={[...products.map((p) => p.name), 'Total litres', 'Sales PKR']} rows={tree} open={[thisMonth()]} />}
      <SystemVsMeter />
    </Stack>
  );
}

/** One bar per period; hover or focus shows the full figures. The breakdown table below holds the same data. */
function Bars({ data, view, dates }: { data: { key: string; litres: number; sales: number }[]; view: View; dates: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.litres)), H = 200;
  return (
    <ScrollArea type="auto"><div style={{ minWidth: data.length * 30, paddingTop: 18, paddingBottom: 12 }}>
      <div style={{ position: 'relative', height: H, display: 'flex', alignItems: 'flex-end', gap: 2, borderBottom: '1px solid var(--mantine-color-gray-4)', backgroundImage: 'linear-gradient(var(--mantine-color-gray-2) 1px, transparent 1px)', backgroundSize: '100% 25%' }}>
        {data.map((d) => (
          <Tooltip key={d.key} withArrow label={<><b>{label(view, d.key)}</b><br />{num(d.litres)} L · {pkr(d.sales)}</>}>
            <div tabIndex={0} aria-label={`${label(view, d.key)}: ${num(d.litres)} litres`} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
              {d.litres > 0 && <Text fz={10} fw={700} lh={1.4}>{compact(d.litres)}</Text>}
              <div style={{ width: '70%', maxWidth: 24, height: Math.max(d.litres ? 2 : 0, (d.litres / max) * (H - 20)), background: '#0E6E7C', borderRadius: '4px 4px 0 0' }} />
            </div>
          </Tooltip>))}
      </div>
      {dates && <div style={{ display: 'flex', gap: 2 }}>{data.map((d) => <Text key={d.key} fz={10} c="dimmed" ta="center" style={{ flex: 1 }} lh={1.2} mt={4}>{view === 'month' ? monthLabel(d.key) : dayLabel(d.key).slice(5)}</Text>)}</div>}
      {!dates && <Group justify="space-between" mt={4}><Text size="xs" c="dimmed">{label(view, data[0].key)}</Text><Text size="xs" c="dimmed">{label(view, data[data.length - 1].key)}</Text></Group>}
    </div></ScrollArea>
  );
}

const ST: Record<string, [string, string]> = { ok: ['Within limit', 'green'], over: ['Over limit', 'red'], counted: ['In the next reading', 'gray'], waiting: ['Waiting for day close', 'gray'] };

function SystemVsMeter() {
  const [from, setFrom] = useState(addDays(todayPk(), -29));
  const [to, setTo] = useState(todayPk());
  const [branch, setBranch] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['meter-daily', from, to], queryFn: () => api('/reports/meter-daily', { query: { from, to } }), enabled: !!from && !!to && from <= to });
  const rows: any[] = (data?.rows ?? []).filter((r: any) => !branch || r.branchId === branch), read = rows.filter((r) => r.diff != null);
  const sum = (k: string) => read.reduce((s, r) => s + r[k], 0), sold = sum('sold'), diff = sum('diff'), over = rows.filter((r) => r.status === 'over').length;
  return (
    <Stack>
      <div><h2 className="cb-h2">System vs meter</h2><Text size="xs" c="dimmed" mt={4}>Litres pumped (closing less opening reading) against litres sold in the system. After days without a reading, the next one covers them all.</Text></div>
      <Card p="sm"><Stack gap={12}>
      <Bar>
        <Group align="flex-end"><FromTo {...{ from, to, setFrom, setTo }} /></Group><Csv name={`system-vs-meter-${from}-to-${to}`} rows={() => rows.map((r) => ({ Date: r.date, 'Covers since': r.since ?? r.date, Branch: r.branch, 'Opening meter': r.open, 'Closing meter': r.close ?? '', 'Pumped (L)': r.pumped ?? '', 'Sold in system (L)': r.sold, 'Difference (L)': r.diff ?? '', '%': r.pct ?? '', 'Accepted (L)': r.allowed, Status: ST[r.status][0], Reason: r.reason ?? '' }))} />
      </Bar>
      {(data?.branches ?? []).length > 1 && <Group gap={6}>{[{ id: null, name: 'All branches' }, ...data.branches].map((b: any) => <button type="button" key={b.id ?? 'all'} className="cb-toggle" aria-pressed={branch === b.id} onClick={() => setBranch(b.id)}>{b.name}</button>)}</Group>}
      </Stack></Card>
      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Stat look="small" label="Pumped (meter)" value={signed(sum('pumped')) + ' L'} /><Stat look="small" label="Sold (system)" value={num(sold) + ' L'} sub="Up to each reading" />
        <Stat look="small" label="Difference" value={signed(diff) + ' L'} sub={sold ? `${signed(Math.round((diff / sold) * 1000) / 10)}% of litres sold` : undefined} /><Stat look="small" label="Days to check" value={over} color={over ? 'red' : undefined} />
      </SimpleGrid>
      {rows.length ? <Card flush><ScrollArea><Table miw={960}>
        <Table.Thead><Table.Tr><Th>Date</Th><Th>Branch</Th><Th right>Opening meter</Th><Th right>Closing meter</Th><Th right>Pumped</Th><Th right>Sold in system</Th><Th right>Difference</Th><Th right>%</Th><Th right>Accepted</Th><Th>Status</Th></Table.Tr></Table.Thead>
        <Table.Tbody>{rows.map((r) => <Table.Tr key={r.date + r.branchId}>
          <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(r.date)}{r.since && <Text size="xs" c="dimmed">since {dateLabel(r.since)}</Text>}</Table.Td><Table.Td>{r.branch}</Table.Td><R>{num(r.open)}</R><R>{r.close == null ? '–' : num(r.close)}</R><R>{r.pumped == null ? '–' : signed(r.pumped)}</R><R>{num(r.sold)}</R>
          <R c={r.status === 'over' ? 'red.7' : undefined}>{r.diff == null ? '–' : signed(r.diff)}</R><R>{r.pct == null ? '–' : signed(r.pct)}</R><R>±{num(r.allowed)} L ({r.allowedPct}%)</R>
          <Table.Td><StatusBadge color={ST[r.status][1]}>{ST[r.status][0]}</StatusBadge>{r.reason && <Text size="xs" c="dimmed">Reason: {r.reason}</Text>}</Table.Td>
        </Table.Tr>)}</Table.Tbody>
      </Table></ScrollArea></Card> : <Empty>No readings or sales at a branch with a meter in these days.</Empty>}
      <ReadingForm branches={data?.branches ?? []} />
    </Stack>
  );
}

/** The rep enters the reading at the day close; the owner or admin can add or correct one here. */
function ReadingForm({ branches }: { branches: any[] }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [date, setDate] = useState(todayPk());
  const [reading, setReading] = useState<number | ''>('');
  const [note, setNote] = useState('');
  const branchId = picked ?? branches[0]?.id ?? null;
  if (!branches.length || !me) return null;
  const save = () => confirmAction('Save meter reading?', `${branches.find((b) => b.id === branchId)?.name} · ${dateLabel(date)} · ${num(Number(reading))} L`, 'Save', async () => {
    try { await post('/reports/meter', { branchId, date, reading, note: note || undefined }); ok('Reading saved.'); setReading(''); setNote(''); qc.invalidateQueries({ queryKey: ['meter-daily'] }); } catch (e) { fail(e); }
  }, false);
  return (
    <Group className="cb-bar" align="flex-end" wrap="wrap">
      <Select label="Add or correct a reading" w={200} value={branchId} onChange={setPicked} data={branches.map((b) => ({ value: b.id, label: b.name }))} allowDeselect={false} />
      <TextInput type="date" label="Date" value={date} max={todayPk()} onChange={(e) => setDate(e.currentTarget.value)} />
      <NumberInput label="Meter reading (L)" w={170} value={reading} min={0} thousandSeparator="," allowDecimal={false} onChange={(v) => setReading(v === '' ? '' : Number(v))} />
      <TextInput label="Reason (if over the limit)" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      <Button ml="auto" disabled={reading === ''} onClick={save}>Save reading</Button>
    </Group>
  );
}
