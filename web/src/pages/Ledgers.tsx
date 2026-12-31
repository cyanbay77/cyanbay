import { useMemo, useState } from 'react';
import { Anchor, Button, Group, Modal, NumberInput, ScrollArea, SegmentedControl, Select, SimpleGrid, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { addDays, dateLabel, num, pkr, roleName, signed, timeLabel, todayPk, txLabel } from '../format';
import { Actions, Card, Csv, Empty, FromTo, Page, R, Stat, StatusBadge, Th, fail, ok } from '../components/ui';

const ORDER = ['Owner', 'Admin', 'Branch reps', 'Riders', 'Accounts', 'Sales and income', 'Expenses', 'Other'];
/** Cash, stock and costs grow with a debit; sales, deposits held and capital grow with a credit. Amounts are shown as In and Out either way. */
const flips = (type?: string) => ['REVENUE', 'LIABILITY', 'EQUITY'].includes(type ?? '');

/** Cash ledgers (per person, JazzCash, bank, income, expenses) and inventory ledgers (per holder), newest entry first. */
export default function Ledgers() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const stock = me!.role !== 'ACCOUNTANT', view = stock && params.get('view') === 'stock' ? 'stock' : 'cash';
  const from = params.get('from') || addDays(todayPk(), -29), to = params.get('to') || todayPk();
  const set = (o: Record<string, string>) => { const p = new URLSearchParams(params); Object.entries(o).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k))); setParams(p, { replace: true }); };
  const [adjusting, setAdjusting] = useState(false);
  const range = { from, to, setFrom: (d: string) => set({ from: d }), setTo: (d: string) => set({ to: d }) };
  return (
    <Page title="Ledgers" actions={me!.role === 'OWNER' && <Button onClick={() => setAdjusting(true)}>Ledger adjustment</Button>}>
      {stock && <Group><SegmentedControl value={view} onChange={(v) => set({ view: v === 'stock' ? v : '' })} data={[{ value: 'cash', label: 'Cash ledger' }, { value: 'stock', label: 'Inventory ledger' }]} /></Group>}
      {view === 'cash' ? <CashLedger code={params.get('code')} setCode={(c) => set({ code: c })} range={range} /> : <StockLedger holder={params.get('holder')} setHolder={(h) => set({ holder: h })} range={range} />}
      {adjusting && <Adjust start={params.get('code')} onClose={() => setAdjusting(false)} />}
    </Page>
  );
}

export type Range = Parameters<typeof FromTo>[0];
const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/ledger/accounts') });
const grouped = (list: any[]) => ORDER.map((g) => ({ group: g, items: list.filter((a) => a.group === g).map((a) => ({ value: a.code, label: a.name + (a.branch ? ' · ' + a.branch : '') })) })).filter((g) => g.items.length);

/** With `statement` the account is fixed and the bank or JazzCash reference has its own column. */
export function CashLedger({ code, setCode, range, statement }: { code: string | null; setCode?: (c: string) => void; range: Range; statement?: boolean }) {
  const { me } = useAuth();
  const accounts = useAccounts(), list = accounts.data ?? [];
  const mine = list.find((a) => a.code === 'cash:' + me!.id) ?? list[0], sel = statement ? code : list.find((a) => a.code === code)?.code ?? mine?.code ?? null;
  const { from, to } = range;
  const { data, error } = useQuery({ queryKey: ['ledger', sel, from, to], queryFn: () => api(`/ledger/accounts/${encodeURIComponent(sel!)}`, { query: { from, to } }), enabled: !!sel && from <= to });
  const L = useMemo(() => {
    if (!data) return null;
    const k = flips(data.account.type) ? -1 : 1, rows = data.rows.map((r: any) => ({ ...r, in: k > 0 ? r.debit : r.credit, out: k > 0 ? r.credit : r.debit, balance: k * r.balance }));
    const sum = (f: string) => rows.reduce((s: number, r: any) => s + r[f], 0);
    return { name: data.account.name, rows, opening: k * data.opening, closing: k * data.closing, in: sum('in'), out: sum('out'), transit: data.transit };
  }, [data]);
  const link = ['income', 'cost'].includes(kindOf(data?.account.type));
  return <>
    <Group className="cb-bar" align="flex-end" justify="space-between" wrap="wrap">
      <Group align="flex-end">{!statement && <Select label="Whose ledger" w={330} maw="100%" searchable allowDeselect={false} value={sel} onChange={(v) => v && setCode?.(v)} data={grouped(list)} />}<FromTo {...range} /></Group>
      {L && <Csv name={`${statement ? 'statement' : 'ledger'}-${L.name}-${from}-to-${to}`} rows={() => L.rows.map((r: any) => ({ Date: r.postingDate, Time: timeLabel(r.createdAt), ID: r.ref, ...(statement ? { Reference: r.reference ?? '' } : {}), Description: [txLabel(r.type), r.note].filter(Boolean).join(' · '), 'Recorded by': r.by, Counterparty: r.counterparty, Type: r.internal ? 'Internal' : 'External', In: r.in, Out: r.out, Balance: r.balance }))} />}
    </Group>
    {error && <Empty>{(error as Error).message}</Empty>}
    {L && <>
      <SimpleGrid cols={{ base: 2, md: 5 }}>
        <Stat look="small" label="Opening balance" value={'PKR ' + signed(L.opening)} sub={dateLabel(from)} /><Stat look="small" label={link ? 'Added' : 'Money in'} value={pkr(L.in)} color={link ? undefined : 'green'} /><Stat look="small" label={link ? 'Taken off' : 'Money out'} value={pkr(L.out)} color={link ? undefined : 'red'} />
        <Stat look="small" label="Movement" value={'PKR ' + signed(L.in - L.out)} color={L.in < L.out ? 'red' : undefined} /><Stat look="tint" label="Closing balance" value={'PKR ' + signed(L.closing)} sub={L.transit ? `${pkr(L.transit)} of it is sent, in transit` : dateLabel(to)} />
      </SimpleGrid>
      <Card flush><ScrollArea><Table miw={900}>
        <Table.Thead><Table.Tr><Th>Date</Th><Th>ID</Th>{statement && <Th>Reference</Th>}<Th>Description</Th><Th>Counterparty</Th><Th>Type</Th><Th right>In</Th><Th right>Out</Th><Th right>Balance</Th></Table.Tr></Table.Thead>
        <Table.Tbody>
          <Table.Tr className="cb-total"><Table.Td>{dateLabel(to)}</Table.Td><Table.Td colSpan={statement ? 5 : 4}>Closing balance</Table.Td><R b>{num(L.in)}</R><R b>{num(L.out)}</R><R b>{signed(L.closing)}</R></Table.Tr>
          {L.rows.map((r: any, i: number) => <Table.Tr key={r.id + i}>
            <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(r.postingDate)}<Text size="xs" c="dimmed">{timeLabel(r.createdAt)}</Text></Table.Td><Table.Td style={{ whiteSpace: 'nowrap' }}>{r.ref}</Table.Td>
            {statement && <Table.Td style={{ whiteSpace: 'nowrap' }}>{r.reference || '–'}</Table.Td>}
            <Table.Td>{txLabel(r.type)}{noteOf(r, statement) ? ' · ' + noteOf(r, statement) : ''}<Text size="xs" c="dimmed">{r.by}</Text></Table.Td>
            <Table.Td>{r.customerId && me!.role !== 'ACCOUNTANT' ? <Anchor component={Link} to={'/customers/' + r.customerId} size="sm">{r.counterparty}</Anchor> : r.counterparty || '–'}</Table.Td>
            <Table.Td><StatusBadge color={r.internal ? 'teal' : 'orange'}>{r.internal ? 'Internal' : 'External'}</StatusBadge></Table.Td>
            <R c={link ? undefined : 'green'}>{r.in ? num(r.in) : ''}</R><R c={link ? undefined : 'red.7'}>{r.out ? num(r.out) : ''}</R><R c={r.balance < 0 ? 'red.7' : undefined}>{signed(r.balance)}</R>
          </Table.Tr>)}
          <Table.Tr c="dimmed" className="cb-opening"><Table.Td>{dateLabel(from)}</Table.Td><Table.Td colSpan={statement ? 7 : 6}>Opening balance</Table.Td><R>{signed(L.opening)}</R></Table.Tr>
        </Table.Tbody>
      </Table></ScrollArea>{!L.rows.length && <Empty>No entries in this period.</Empty>}</Card>
    </>}
  </>;
}
const noteOf = (r: any, statement?: boolean) => (statement && r.reference && r.note ? String(r.note).split(' · ').filter((x) => x !== 'Ref ' + r.reference).join(' · ') : r.note);
const kindOf = (type?: string) => (type === 'REVENUE' ? 'income' : type === 'EXPENSE' ? 'cost' : 'money');

function StockLedger({ holder, setHolder, range }: { holder: string | null; setHolder: (h: string) => void; range: Range }) {
  const stock = useQuery({ queryKey: ['stock'], queryFn: () => api('/stock') }), places: any[] = stock.data?.places ?? [];
  const sel = places.find((p) => p.holder === holder)?.holder ?? places.find((p) => p.mine)?.holder ?? places[0]?.holder ?? null, name = places.find((p) => p.holder === sel)?.name ?? '';
  const { from, to } = range;
  const { data: L, error } = useQuery({ queryKey: ['stock', 'ledger', sel, from, to], queryFn: () => api(`/stock/${sel}/ledger`, { query: { from, to } }), enabled: !!sel && from <= to });
  const plus = (v: number) => (v ? (v > 0 ? '+' : '−') + num(Math.abs(v)) : '–'), products: any[] = L?.products ?? [], rows: any[] = L ? [...L.rows].reverse() : [];
  const sum = (id: string, dir: 1 | -1) => rows.reduce((s, r) => s + Math.max(0, dir * (r.change[id] ?? 0)), 0);
  const text = (r: any) => [txLabel(r.type), r.note].filter(Boolean).join(' · ');
  return <>
    <Group className="cb-bar" align="flex-end" justify="space-between" wrap="wrap">
      <Group align="flex-end"><Select label="Whose stock" w={330} maw="100%" searchable allowDeselect={false} value={sel} onChange={(v) => v && setHolder(v)} data={places.map((p) => ({ value: p.holder, label: p.name + (p.person ? ' · ' + p.person : '') }))} /><FromTo {...range} /></Group>
      {L && <Csv name={`stock-${name}-${from}-to-${to}`} rows={() => rows.map((r) => ({ Date: r.date, Time: timeLabel(r.createdAt), ID: r.ref, Description: text(r), 'Recorded by': r.by, Counterparty: r.other || (r.type === 'stockPurchase' ? 'Supplier' : ''), Type: r.type.startsWith('stock') && r.type !== 'stockPurchase' ? 'Internal' : 'External', ...Object.fromEntries(products.flatMap((p) => [[p.name, r.change[p.id] ?? 0], [p.name + ' balance', r.balance[p.id]]])) }))} />}
    </Group>
    {error && <Empty>{(error as Error).message}</Empty>}
    {L && <>
      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>{products.map((p) => <Stat look="small" key={p.id} label={p.name} value={num(L.closing[p.id])} sub={`Opening ${num(L.opening[p.id])} · in ${num(sum(p.id, 1))} · out ${num(sum(p.id, -1))} · movement ${plus(L.closing[p.id] - L.opening[p.id])}`} />)}</SimpleGrid>
      <Card flush><ScrollArea><Table miw={760 + products.length * 170}>
        <Table.Thead><Table.Tr><Th>Date</Th><Th>ID</Th><Th>Description</Th><Th>Counterparty</Th><Th>Type</Th>{products.map((p) => [<Th key={p.id} right>{p.name}</Th>, <Th key={p.id + 'b'} right>Balance</Th>])}</Table.Tr></Table.Thead>
        <Table.Tbody>
          <Table.Tr className="cb-total"><Table.Td>{dateLabel(to)}</Table.Td><Table.Td colSpan={4}>Closing balance</Table.Td>{products.map((p) => [<R key={p.id} b>{plus(L.closing[p.id] - L.opening[p.id])}</R>, <R key={p.id + 'b'} b>{num(L.closing[p.id])}</R>])}</Table.Tr>
          {rows.map((r) => <Table.Tr key={r.ref}>
            <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(r.date)}<Text size="xs" c="dimmed">{timeLabel(r.createdAt)}</Text></Table.Td><Table.Td style={{ whiteSpace: 'nowrap' }}>{r.ref}</Table.Td><Table.Td>{text(r)}<Text size="xs" c="dimmed">{r.by}</Text></Table.Td><Table.Td>{r.other || (r.type === 'stockPurchase' ? 'Supplier' : '–')}</Table.Td>
            <Table.Td>{r.type.startsWith('stock') && r.type !== 'stockPurchase' ? <StatusBadge color="teal">Internal</StatusBadge> : <StatusBadge color="orange">External</StatusBadge>}</Table.Td>
            {products.map((p) => { const v = r.change[p.id] ?? 0; return [<R key={p.id} c={v > 0 ? 'green' : v < 0 ? 'red.7' : 'dimmed'}>{plus(v)}</R>, <R key={p.id + 'b'}>{num(r.balance[p.id])}</R>]; })}
          </Table.Tr>)}
          <Table.Tr c="dimmed" className="cb-opening"><Table.Td>{dateLabel(from)}</Table.Td><Table.Td colSpan={4}>Opening balance</Table.Td>{products.map((p) => [<R key={p.id} />, <R key={p.id + 'b'}>{num(L.opening[p.id])}</R>])}</Table.Tr>
        </Table.Tbody>
      </Table></ScrollArea>{!rows.length && <Empty>No movements in this period.</Empty>}</Card>
    </>}
  </>;
}

/** Owner: put a cash ledger right. The other side goes to cash shortages and excess. */
export function Adjust({ start, onClose, preset }: { start: string | null; onClose: () => void; preset?: { diff: number; date: string } }) {
  const qc = useQueryClient();
  const list = (useAccounts().data ?? []).filter((a) => a.code.startsWith('cash:') || a.code === 'jazz' || a.code === 'bank');
  const [f, setF] = useState({ holder: start, dir: preset && preset.diff < 0 ? 'out' : 'in', amount: Math.abs(preset?.diff ?? 0), note: '', date: preset?.date ?? todayPk() });
  const acc = list.find((a) => a.code === f.holder), after = (acc?.balance ?? 0) + (f.dir === 'in' ? f.amount : -f.amount);
  return (
    <Modal opened onClose={onClose} title="Ledger adjustment"><Stack>
      <Text size="sm" c="dimmed">For a difference you have checked. It shows as cash shortage or excess in profit and loss. For cash that went to someone, use Handovers.</Text>
      <Select label="Whose ledger" searchable value={acc ? f.holder : null} onChange={(v) => setF({ ...f, holder: v })} data={grouped(list)} />
      <SegmentedControl value={f.dir} onChange={(v) => setF({ ...f, dir: v })} data={[{ value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }]} />
      <Group grow><NumberInput label="Amount (PKR)" min={0} allowDecimal={false} thousandSeparator="," value={f.amount} onChange={(v) => setF({ ...f, amount: Number(v) || 0 })} /><TextInput type="date" label="Date" max={todayPk()} value={f.date} onChange={(e) => setF({ ...f, date: e.currentTarget.value })} /></Group>
      <TextInput label="Reason" placeholder={acc ? `Counted with ${acc.name}` : 'Why it is adjusted'} value={f.note} onChange={(e) => setF({ ...f, note: e.currentTarget.value })} />
      {acc && f.amount > 0 && <Text size="sm">{acc.group === 'Accounts' ? acc.name : `${acc.name} (${roleName[({ Owner: 'OWNER', Admin: 'ADMIN', 'Branch reps': 'BRANCH_REP', Riders: 'RIDER' } as any)[acc.group]] ?? ''})`}: PKR {signed(acc.balance)} now, PKR {signed(after)} after.</Text>}
      <Actions><Button variant="default" onClick={onClose}>Cancel</Button><Button disabled={!acc || !f.amount || f.note.trim().length < 5 || !f.date} onClick={async () => { try { const r = await post('/ledger/adjust', f); ok(r.ref + ' saved.'); ['ledger', 'accounts', 'dashboard', 'day-close'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose(); } catch (e) { fail(e); } }}>Save adjustment</Button></Actions>
    </Stack></Modal>
  );
}
