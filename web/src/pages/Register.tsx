import { useMemo, useState } from 'react';
import { Button, Group, ScrollArea, SimpleGrid, Table, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateLabel, num, pkr, signed, timeLabel, todayPk, txLabel } from '../format';
import { useAuth } from '../auth';
import { Card, Csv, CustomerLink, Empty, Filter, FromTo, Page, R, Stat, StatusBadge, Th } from '../components/ui';
import RegisterEdit from './RegisterEdit';

const SHOWN = 300;
const NONE = { type: [] as string[], branch: [] as string[], scope: [] as string[], customer: [] as string[], by: [] as string[] };
const side = (ls: { name: string; amount: number }[]) => ls.map((l, i) => <div key={i}>{l.name} <Text span size="xs" c="dimmed">{num(l.amount)}</Text></div>);

/** Owner: every entry in the books, with what it did to profit and to cash. */
export default function Register() {
  const [from, setFrom] = useState(todayPk().slice(0, 8) + '01');
  const [to, setTo] = useState(todayPk());
  const [q, setQ] = useState('');
  const [f, setF] = useState(NONE);
  const [edit, setEdit] = useState<string | null>(null);
  const owner = useAuth().me?.role === 'OWNER';
  const { data, error } = useQuery({ queryKey: ['register', from, to], queryFn: () => api('/register', { query: { from, to } }), enabled: !!from && !!to && from <= to });
  const all: any[] = data?.rows ?? [];
  const options = useMemo(() => {
    const uniq = (pick: (r: any) => [string, string] | null) => [...new Map(all.map(pick).filter(Boolean) as [string, string][])].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
    return { type: uniq((r) => [r.type, txLabel(r.type)]), branch: uniq((r) => (r.branchId ? [r.branchId, r.branch] : null)), customer: uniq((r) => (r.customer ? [r.customer.id, `${r.customer.name} · ${r.customer.number}`] : null)), by: uniq((r) => [r.by, r.by]) };
  }, [data]); // eslint-disable-line
  const rows = useMemo(() => {
    const has = (list: string[], v?: string | null) => !list.length || (!!v && list.includes(v)), text = q.trim().toLowerCase();
    return all.filter((r) => has(f.type, r.type) && has(f.branch, r.branchId) && has(f.scope, r.internal ? 'internal' : 'external') && has(f.customer, r.customer?.id) && has(f.by, r.by)
      && (!text || [r.ref, txLabel(r.type), r.description, r.by, r.branch, r.customer?.name, r.customer?.number, r.customer?.idn, r.amount, ...r.debits.map((l: any) => l.name), ...r.credits.map((l: any) => l.name)].some((v) => String(v ?? '').toLowerCase().includes(text))));
  }, [data, q, f]); // eslint-disable-line
  const sum = (k: string) => rows.reduce((s, r) => s + r[k], 0);
  const filtered = !!q || Object.values(f).some((v) => v.length);
  return (
    <Page title="Register" actions={<Csv name={`register-${from}-to-${to}`} rows={() => rows.map((r) => ({ Date: r.date, Time: timeLabel(r.createdAt), ID: r.ref, Type: txLabel(r.type), Branch: r.branch ?? '', 'Internal / External': r.internal ? 'Internal' : 'External', Customer: r.customer?.name ?? '', 'Customer number': r.customer?.number ?? '', IDN: r.customer?.idn ?? '', Description: r.description ?? '', Amount: r.amount, 'P&L impact': r.pl, Cash: r.cash, 'GL debit': r.debits.map((l: any) => `${l.name} ${l.amount}`).join('; '), 'GL credit': r.credits.map((l: any) => `${l.name} ${l.amount}`).join('; '), 'Recorded by': r.by, 'Updated by': r.updatedBy ? `${r.updatedBy} · ${dateLabel(r.updatedAt)} ${timeLabel(r.updatedAt)}` : '' }))} />}>
      <Card p="sm"><Group align="flex-end" wrap="wrap">
        <FromTo {...{ from, to, setFrom, setTo }} />
        <TextInput label="Search" placeholder="ID, customer, account, amount" value={q} onChange={(e) => setQ(e.currentTarget.value)} w={240} />
        <Filter label="Type" data={options.type} value={f.type} onChange={(v) => setF({ ...f, type: v })} />
        <Filter label="Branch" data={options.branch} value={f.branch} onChange={(v) => setF({ ...f, branch: v })} />
        <Filter label="Internal / External" data={[{ value: 'internal', label: 'Internal' }, { value: 'external', label: 'External' }]} value={f.scope} onChange={(v) => setF({ ...f, scope: v })} />
        <Filter label="Customer" data={options.customer} value={f.customer} onChange={(v) => setF({ ...f, customer: v })} w={230} />
        <Filter label="Recorded by" data={options.by} value={f.by} onChange={(v) => setF({ ...f, by: v })} />
        {filtered && <Button ml="auto" variant="default" onClick={() => { setF(NONE); setQ(''); }}>Clear filters</Button>}
      </Group></Card>
      {error && <Empty>{(error as Error).message}</Empty>}
      {data && <>
        <SimpleGrid cols={{ base: 2, md: 4 }}>
          <Stat look="small" label="Entries" value={num(rows.length)} /><Stat look="small" label="Sales" value={pkr(sum('sales'))} />
          <Stat look="small" label="P&L impact" value={'PKR ' + signed(sum('pl'))} color={sum('pl') < 0 ? 'red' : undefined} /><Stat look="small" label="Cash movement" value={'PKR ' + signed(sum('cash'))} sub="Cash, JazzCash and bank together" />
        </SimpleGrid>
        <Card flush><ScrollArea><Table miw={1700}>
          <Table.Thead><Table.Tr><Th>Date and time</Th><Th>ID · type</Th><Th>Branch</Th><Th>Internal / External</Th><Th>Customer · IDN</Th><Th>Description</Th><Th right>Amount</Th><Th right>P&L impact</Th><Th right>Cash</Th><Th>GL debit</Th><Th>GL credit</Th><Th>Recorded by</Th><Th>Updated by</Th>{owner && <Th />}</Table.Tr></Table.Thead>
          <Table.Tbody>{rows.slice(0, SHOWN).map((r) => <Table.Tr key={r.id}>
            <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(r.date)}<Text size="xs" c="dimmed">{timeLabel(r.createdAt)}</Text></Table.Td>
            <Table.Td style={{ whiteSpace: 'nowrap' }}>{r.ref}<Text size="xs" c="dimmed">{txLabel(r.type)}{r.edited ? ' · edited' : ''}</Text></Table.Td>
            <Table.Td>{r.branch ?? '–'}</Table.Td><Table.Td><StatusBadge color={r.internal ? 'teal' : 'orange'}>{r.internal ? 'Internal' : 'External'}</StatusBadge></Table.Td>
            <Table.Td>{r.customer ? <><CustomerLink c={r.customer} />{r.customer.idn && <Text size="xs" c="dimmed">{r.customer.idn}</Text>}</> : '–'}</Table.Td>
            <Table.Td maw={260}>{r.description}</Table.Td><R>{num(r.amount)}</R><R c={r.pl < 0 ? 'red.7' : r.pl > 0 ? 'green' : undefined}>{r.pl ? signed(r.pl) : '–'}</R><R c={r.cash < 0 ? 'red.7' : r.cash > 0 ? 'green' : undefined}>{r.cash ? signed(r.cash) : '–'}</R>
            <Table.Td>{side(r.debits)}</Table.Td><Table.Td>{side(r.credits)}</Table.Td><Table.Td>{r.by}</Table.Td>
            <Table.Td>{r.updatedBy ? <>{r.updatedBy}<Text size="xs" c="dimmed">{dateLabel(r.updatedAt)} {timeLabel(r.updatedAt)}</Text></> : '–'}</Table.Td>
            {owner && <Table.Td ta="right"><Button size="compact-xs" variant="outline" onClick={() => setEdit(r.id)}>{r.blocked ? 'Why locked' : 'Edit'}</Button></Table.Td>}
          </Table.Tr>)}</Table.Tbody>
        </Table></ScrollArea>{!rows.length && <Empty>No entries match.</Empty>}</Card>
        {rows.length > SHOWN && <Text size="xs" c="dimmed">Showing the first {SHOWN} of {num(rows.length)}. Narrow the filters, or export the CSV for all of them.</Text>}
      </>}
      {edit && <RegisterEdit id={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}
