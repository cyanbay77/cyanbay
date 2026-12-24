import { useEffect, useState } from 'react';
import { Anchor, Button, Group, Modal, ScrollArea, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { amount, dateLabel, num, pkr } from '../format';
import TemporaryPassword, { TempPassword } from '../components/TemporaryPassword';
import { Card, Empty, Filter, Page, R, downloadCsv, fail, ok } from '../components/ui';

export const STATUS: Record<string, [string, string]> = { PENDING: ['Waiting for approval', 'orange'], ACTIVE: ['Active', 'green'], DEACTIVATION_REQUESTED: ['Deactivation requested', 'red'], DEACTIVATED: ['Deactivated', 'gray'], REJECTED: ['Rejected', 'red'] };

const PAGE = 50;
const NONE = { area: [] as string[], sales: [] as string[], status: [] as string[] };
/** What is owed is plain, what we owe the customer (advance, refundable) is in brackets. */
const Money = ({ v, to }: { v: number; to: string }) => <Anchor component={Link} to={to} size="sm" c={v > 0 ? 'red.7' : v < 0 ? 'teal.8' : 'dimmed'}>{amount(v)}</Anchor>;

export default function Customers() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const [text, setText] = useState('');
  const [q] = useDebouncedValue(text, 250);
  const [f, setF] = useState(NONE);
  const [sort, setSort] = useState({ key: 'number', dir: 'asc' });
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setPage(0), [q, f, sort]);
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const people = useQuery({ queryKey: ['sales-people'], queryFn: () => api<any[]>('/setup/sales-people') });
  const query = { q, areas: f.area.join(','), sales: f.sales.join(','), statuses: f.status.join(','), sort: sort.key, dir: sort.dir };
  const { data } = useQuery({ queryKey: ['customers', query, page], queryFn: () => api('/customers/table', { query: { ...query, skip: page * PAGE, take: PAGE } }), placeholderData: keepPreviousData });
  const rows: any[] = data?.rows ?? [], pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));
  const exportAll = async () => {
    setBusy(true);
    try {
      const all = await api('/customers/table', { query: { ...query, take: 20000 } });
      downloadCsv('customers', all.rows.map((c: any) => ({ Customer: c.name, IDN: c.idn ?? '', 'Customer ID': c.number, Phone: c.phone, Address: c.address ?? '', 'Reg date': c.joinedOn, Area: c.area ?? '', 'Sales person': c.salesPerson ?? '', Status: STATUS[c.status][0], '19L on rent': c.bottles, 'Credit limit': c.creditLimit, 'Water balance': c.water, 'Deposit (due + / refundable -)': c.deposit, Total: c.total, 'Loyalty points': c.points })));
    } catch (e) { fail(e); }
    setBusy(false);
  };
  const H = ({ k, children, right }: { k: string; children: string; right?: boolean }) => <Table.Th ta={right ? 'right' : undefined} style={{ verticalAlign: 'bottom', cursor: 'pointer' }} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined} onClick={() => setSort({ key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' })}>{children}{sort.key === k ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</Table.Th>;
  const filtered = !!text || Object.values(f).some((v) => v.length);
  return (
    <Page title="Customers" actions={<Group><Button variant="default" loading={busy} onClick={exportAll}>Export CSV</Button><Button onClick={() => setAdding(true)}>Add customer</Button></Group>}>
      <Card><Group align="flex-end" wrap="wrap">
        <TextInput label="Search" placeholder="Name, CB number, IDN, phone, address" w={290} value={text} onChange={(e) => setText(e.currentTarget.value)} />
        <Filter label="Area" data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} value={f.area} onChange={(v) => setF({ ...f, area: v })} />
        <Filter label="Sales person" data={[...(people.data ?? []).map((p) => ({ value: p.id, label: p.name })), { value: 'none', label: 'Not set' }]} value={f.sales} onChange={(v) => setF({ ...f, sales: v })} />
        <Filter label="Status" data={Object.entries(STATUS).map(([v, [label]]) => ({ value: v, label }))} value={f.status} onChange={(v) => setF({ ...f, status: v })} />
        {filtered && <Button variant="subtle" onClick={() => { setText(''); setF(NONE); }}>Clear all filters</Button>}
      </Group></Card>
      {data && <Text size="sm" fw={600}>{num(data.total)} customer{data.total === 1 ? '' : 's'} · owed {pkr(data.owed)}</Text>}
      <Card p="xs">
        <ScrollArea><Table striped miw={1080} horizontalSpacing={6} verticalSpacing={6} fz="sm">
          <Table.Thead><Table.Tr><H k="name">Customer · IDN</H><H k="number">Customer ID</H><H k="phone">Phone</H><H k="joinedOn">Reg date</H><H k="area">Area</H><H k="salesPerson">Sales person</H><H k="status">Status</H><H k="bottles" right>19L on rent</H><H k="creditLimit" right>Credit limit</H><H k="water" right>Water balance</H><H k="deposit" right>Deposit</H><H k="total" right>Total</H><H k="points" right>Loyalty points</H></Table.Tr></Table.Thead>
          <Table.Tbody>{rows.map((c) => { const s = STATUS[c.status], to = '/customers/' + c.id; return <Table.Tr key={c.id}>
            <Table.Td><Anchor component={Link} to={to} size="sm" fw={600}>{c.name}</Anchor>{c.idn && <Text size="xs" c="dimmed">{c.idn}</Text>}</Table.Td><Table.Td style={{ whiteSpace: 'nowrap' }}>{c.number}</Table.Td><Table.Td style={{ whiteSpace: 'nowrap' }}>{c.phone}</Table.Td><Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(c.joinedOn)}</Table.Td>
            <Table.Td>{c.area ?? <Text span size="sm" c="dimmed">Not set</Text>}</Table.Td><Table.Td>{c.salesPerson ?? '–'}</Table.Td><Table.Td><Text size="sm" c={s[1] + '.8'}>{s[0]}</Text></Table.Td>
            <R><Anchor component={Link} to={to + '?tab=bottles'} size="sm">{num(c.bottles)}</Anchor></R><R>{num(c.creditLimit)}</R><R><Money v={c.water} to={to + '?tab=water'} /></R><R><Money v={c.deposit} to={to + '?tab=deposit'} /></R><R b><Money v={c.total} to={to + '?tab=water'} /></R><R><Anchor component={Link} to={to + '?tab=points'} size="sm">{num(c.points)}</Anchor></R>
          </Table.Tr>; })}</Table.Tbody>
        </Table></ScrollArea>
        {data && !rows.length && <Empty>No customers match.</Empty>}
        <Group justify="space-between" mt="xs"><Text size="xs" c="dimmed">Balances: owed to us is plain; an advance or a refundable deposit is in brackets.</Text>
          <Group gap="xs"><Button size="xs" variant="default" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button><Text size="sm">Page {page + 1} of {pages}</Text><Button size="xs" variant="default" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button></Group></Group>
      </Card>
      {adding && <AddCustomer areas={areas.data ?? []} people={people.data ?? []} owner={me!.role === 'OWNER'} onClose={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['customers'] }); }} />}
    </Page>
  );
}

/** The sales people in use, plus the one already chosen. */
export const salesOptions = (people: any[], current?: string | null) => people.filter((p) => p.active || p.id === current).map((p) => ({ value: p.id, label: p.name }));

function AddCustomer({ areas, people, owner, onClose }: { areas: any[]; people: any[]; owner: boolean; onClose: () => void }) {
  const [f, setF] = useState({ name: '', phone: '', address: '', idn: '', salesPersonId: null as string | null, areaId: areas[0]?.id ?? '' });
  const [temp, setTemp] = useState<TempPassword | null>(null);
  const [saving, setSaving] = useState(false);
  if (temp) return <TemporaryPassword t={temp} onClose={onClose} />;
  return (
    <Modal opened onClose={onClose} title="Add customer">
      <Stack>
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <TextInput label="Mobile" value={f.phone} onChange={(e) => setF({ ...f, phone: e.currentTarget.value })} />
        <TextInput label="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.currentTarget.value })} />
        <TextInput label="IDN (optional)" value={f.idn} onChange={(e) => setF({ ...f, idn: e.currentTarget.value })} />
        <Select label="Sales person" placeholder="Not set" clearable value={f.salesPersonId} onChange={(v) => setF({ ...f, salesPersonId: v })} data={salesOptions(people)} />
        <Select label="Service area" value={f.areaId} onChange={(v) => setF({ ...f, areaId: v ?? '' })} data={areas.map((a) => ({ value: a.id, label: a.name }))} />
        {owner && <Text size="xs" c="dimmed">After saving you get a temporary password to give to the customer. No SMS is needed.</Text>}
        <Button loading={saving} onClick={async () => { setSaving(true); try { const c = await post('/customers', { ...f, idn: f.idn || undefined, salesPersonId: f.salesPersonId ?? undefined }); ok(`${c.name} added as ${c.number}${owner ? '.' : '. Waiting for owner approval.'}`); if (c.temporaryPassword) setTemp(c); else onClose(); } catch (e) { fail(e); } setSaving(false); }}>Save</Button>
      </Stack>
    </Modal>
  );
}
