import { useState } from 'react';
import { Button, Checkbox, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, patch, post } from '../api';
import { dateLabel, pkr, roleName, todayPk } from '../format';
import { Card, Page, StatusBadge, confirmAction, fail, ok } from '../components/ui';
import { Banners, StoreItems } from './CustomerAppSetup';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Owner only: staff, service areas (days, rider) and their prices. Changes apply only on Save. */
export default function Setup() {
  return (
    <Page title="Setup">
      <Tabs defaultValue="users">
        <Tabs.List><Tabs.Tab value="users">Staff</Tabs.Tab><Tabs.Tab value="areas">Service areas & prices</Tabs.Tab><Tabs.Tab value="banners">Customer banners</Tabs.Tab><Tabs.Tab value="store">Store items & points</Tabs.Tab></Tabs.List>
        <Tabs.Panel value="users" pt="md"><Users /></Tabs.Panel>
        <Tabs.Panel value="areas" pt="md"><Areas /></Tabs.Panel>
        <Tabs.Panel value="banners" pt="md"><Banners /></Tabs.Panel>
        <Tabs.Panel value="store" pt="md"><StoreItems /></Tabs.Panel>
      </Tabs>
    </Page>
  );
}

function Users() {
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<any[]>('/setup/branches') });
  const [f, setF] = useState({ name: '', phone: '', role: 'RIDER', branchId: 'MC' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] });
  return (
    <Stack>
      <Card><Group align="flex-end" wrap="wrap">
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <TextInput label="Mobile" value={f.phone} onChange={(e) => setF({ ...f, phone: e.currentTarget.value })} />
        <Select label="Role" value={f.role} onChange={(v) => setF({ ...f, role: v ?? 'RIDER' })} data={['ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER'].map((r) => ({ value: r, label: roleName[r] }))} />
        <Select label="Branch" value={f.branchId} onChange={(v) => setF({ ...f, branchId: v ?? '' })} data={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        <Button onClick={async () => { try { const r = await post('/users', f); ok(r.message); setF({ ...f, name: '', phone: '' }); refresh(); } catch (e) { fail(e); } }}>Add user</Button>
      </Group><Text size="xs" c="dimmed" mt="xs">They get an SMS code to set their own password.</Text></Card>
      <Card><Table><Table.Thead><Table.Tr><Table.Th>Name</Table.Th><Table.Th>Mobile</Table.Th><Table.Th>Role</Table.Th><Table.Th>Branch</Table.Th><Table.Th>Status</Table.Th><Table.Th /></Table.Tr></Table.Thead><Table.Tbody>
        {(users.data ?? []).map((u) => <Table.Tr key={u.id}><Table.Td>{u.name}</Table.Td><Table.Td>{u.phone}</Table.Td><Table.Td>{roleName[u.role]}</Table.Td><Table.Td>{u.branchId ?? '—'}</Table.Td>
          <Table.Td>{u.active ? (u.mustSetPassword ? <StatusBadge color="orange">Password not set yet</StatusBadge> : <StatusBadge color="green">Active</StatusBadge>) : <StatusBadge color="gray">Deactivated</StatusBadge>}</Table.Td>
          <Table.Td>{u.role !== 'OWNER' && (u.active
            ? <Button size="xs" color="red" variant="light" onClick={() => confirmAction('Deactivate ' + u.name + '?', 'They can no longer sign in.', 'Deactivate', async () => { try { await patch('/users/' + u.id, { active: false }); ok(u.name + ' deactivated.'); refresh(); } catch (e) { fail(e); } })}>Deactivate</Button>
            : <Button size="xs" variant="default" onClick={async () => { try { await patch('/users/' + u.id, { active: true }); refresh(); } catch (e) { fail(e); } }}>Activate</Button>)}</Table.Td></Table.Tr>)}
      </Table.Tbody></Table></Card>
    </Stack>
  );
}

function Areas() {
  const qc = useQueryClient();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users') });
  const [edit, setEdit] = useState<any>(null);
  const [prices, setPrices] = useState<string | null>(null);
  return (
    <Stack>
      {(areas.data ?? []).map((a) => (
        <Card key={a.id}><Group justify="space-between">
          <div><Text fw={600}>{a.name} · {a.branchName}</Text><Text size="sm" c="dimmed">Delivery days: {a.deliveryDays.map((d: number) => DAYS[d]).join(', ') || 'none'} · Rider: {a.rider?.name ?? 'none'}</Text></div>
          <Group><Button variant="default" onClick={() => setEdit({ ...a, riderId: a.rider?.id ?? null })}>Edit</Button><Button variant="default" onClick={() => setPrices(a.id)}>Prices</Button></Group>
        </Group></Card>
      ))}
      {edit && <Modal opened onClose={() => setEdit(null)} title={'Edit ' + edit.name}><Stack>
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <Select label="Rider" clearable value={edit.riderId} onChange={(v) => setEdit({ ...edit, riderId: v })} data={(users.data ?? []).filter((u) => u.role === 'RIDER' && u.active).map((u) => ({ value: u.id, label: u.name }))} />
        <Text size="sm" fw={500}>Delivery days</Text>
        <Group>{DAYS.map((d, i) => <Checkbox key={d} label={d} checked={edit.deliveryDays.includes(i)} onChange={(e) => setEdit({ ...edit, deliveryDays: e.currentTarget.checked ? [...edit.deliveryDays, i].sort() : edit.deliveryDays.filter((x: number) => x !== i) })} />)}</Group>
        <Group><Button onClick={async () => { try { await patch('/setup/areas/' + edit.id, { name: edit.name, riderId: edit.riderId, deliveryDays: edit.deliveryDays }); ok('Saved.'); setEdit(null); qc.invalidateQueries({ queryKey: ['areas'] }); } catch (e) { fail(e); } }}>Save</Button><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button></Group>
      </Stack></Modal>}
      {prices && <AreaPrices id={prices} onClose={() => setPrices(null)} />}
    </Stack>
  );
}

function AreaPrices({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['area-prices', id], queryFn: () => api(`/setup/areas/${id}/prices`) });
  const [draft, setDraft] = useState<Record<string, number> | null>(null);
  const [from, setFrom] = useState(todayPk());
  const cur = q.data?.prices ?? {};
  const d = draft ?? cur;
  return (
    <Modal opened onClose={onClose} title={'Prices · area ' + id} size="lg"><Stack>
      <SimpleGrid cols={{ base: 2, sm: 3 }}>{Object.entries(d).map(([k, v]: any) => <NumberInput key={k} label={k === 'DEP' ? 'Deposit / bottle' : k} value={v} min={0} onChange={(x) => setDraft({ ...d, [k]: Number(x) || 0 })} />)}</SimpleGrid>
      <TextInput type="date" label="Effective from" value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
      <Text size="xs" c="dimmed">New customers get these prices. Existing customers keep their own prices until you change them.</Text>
      <Group><Button onClick={async () => { const changed = Object.fromEntries(Object.entries(d).filter(([k, v]) => cur[k] !== v)); if (!Object.keys(changed).length) return onClose(); try { await post(`/setup/areas/${id}/prices`, { effectiveFrom: from, prices: changed }); ok('Prices saved.'); onClose(); } catch (e) { fail(e); } }}>Save</Button><Button variant="default" onClick={onClose}>Cancel</Button></Group>
      <Table mt="sm"><Table.Thead><Table.Tr><Table.Th>From</Table.Th><Table.Th>Product</Table.Th><Table.Th ta="right">Price</Table.Th></Table.Tr></Table.Thead><Table.Tbody>{(q.data?.history ?? []).map((h: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(h.effectiveFrom)}</Table.Td><Table.Td>{h.productId}</Table.Td><Table.Td ta="right">{pkr(h.price)}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
    </Stack></Modal>
  );
}
