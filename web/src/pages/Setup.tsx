import { ReactNode, useState } from 'react';
import { Button, Checkbox, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, patch, post } from '../api';
import { useAuth } from '../auth';
import { CodeField, codeReady, useCanEdit, useProducts } from '../components/codes';
import { dateLabel, pkr, roleName, todayPk } from '../format';
import { Actions, Card, Page, StatusBadge, confirmAction, fail, ok } from '../components/ui';
import { Banners, StoreItems } from './CustomerAppSetup';
import { DataCheck, ExpenseCategories, LoyaltyPoints, Products, RiderEntries, SalesPeople } from './SetupLists';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const TABS: [string, string, () => ReactNode][] = [
  ['areas', 'Service areas & prices', Areas], ['products', 'Products', Products], ['store', 'Store items', StoreItems], ['points', 'Loyalty points', LoyaltyPoints], ['banners', 'Customer banners', Banners], ['branches', 'Branches', Branches],
  ['users', 'Users & access', Users], ['sales', 'Sales people', SalesPeople], ['expenses', 'Expense categories', ExpenseCategories], ['riders', 'Rider entries', RiderEntries], ['data', 'Data', DataCheck],
];

/** Everything the rest of the app is built on. The owner changes it (changes apply only on Save); the admin looks. */
export default function Setup() {
  const [params, setParams] = useSearchParams();
  const can = useCanEdit();
  const cur = TABS.find(([v]) => v === params.get('tab'))?.[0] ?? 'areas';
  return (
    <Page title="Setup" actions={<Button variant="outline" component={Link} to="/audit">Audit trail</Button>}>
      {!can && <Text size="sm" c="dimmed">You can look at everything here. Only the owner makes changes.</Text>}
      <Tabs value={cur} onChange={(v) => setParams(v ? { tab: v } : {}, { replace: true })} keepMounted={false}>
        <Tabs.List>{TABS.map(([v, label]) => <Tabs.Tab key={v} value={v}>{label}</Tabs.Tab>)}</Tabs.List>
        {TABS.map(([v, , Tab]) => <Tabs.Panel key={v} value={v} pt="md"><Tab /></Tabs.Panel>)}
      </Tabs>
    </Page>
  );
}

const ROLES = ['ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER'].map((r) => ({ value: r, label: roleName[r] }));

function Users() {
  const qc = useQueryClient();
  const can = useCanEdit(), me = useAuth().me!;
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<any[]>('/setup/branches') });
  const [f, setF] = useState({ name: '', phone: '', role: 'RIDER', branchId: 'MC' as string | null });
  const [edit, setEdit] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] });
  const options = (branches.data ?? []).map((b) => ({ value: b.id, label: b.name }));
  const save = async () => {
    setSaving(true);
    try {
      const u = users.data!.find((x) => x.id === edit.id);
      const body = { name: edit.name, ...(edit.phone !== u.phone ? { phone: edit.phone } : {}), ...(edit.role !== u.role ? { role: edit.role } : {}), ...(edit.branchId !== u.branchId ? { branchId: edit.branchId } : {}) };
      await patch('/users/' + edit.id, body); ok('Saved.'); setEdit(null); refresh();
    } catch (e) { fail(e); }
    setSaving(false);
  };
  const was = edit && users.data?.find((x) => x.id === edit.id), self = edit?.id === me.id;
  const signsOut = !!was && (edit.phone !== was.phone || edit.role !== was.role || edit.branchId !== was.branchId);
  return (
    <Stack>
      {can && <Card p="sm"><Group align="flex-end" wrap="wrap">
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <TextInput label="Mobile" value={f.phone} onChange={(e) => setF({ ...f, phone: e.currentTarget.value })} />
        <Select label="Role" allowDeselect={false} value={f.role} onChange={(v) => setF({ ...f, role: v ?? 'RIDER' })} data={ROLES} />
        <Select label="Branch" placeholder="None" clearable={f.role !== 'BRANCH_REP'} value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} data={options} />
        <Button ml="auto" disabled={f.role === 'BRANCH_REP' && !f.branchId} onClick={async () => { try { const r = await post('/users', f); ok(r.message); setF({ ...f, name: '', phone: '' }); refresh(); } catch (e) { fail(e); } }}>Add user</Button>
      </Group><Text size="xs" c="dimmed" mt="xs">They get an SMS code to set their own password.</Text></Card>}
      <Card flush><Table><Table.Thead><Table.Tr><Table.Th>Name</Table.Th><Table.Th>Mobile</Table.Th><Table.Th>Role</Table.Th><Table.Th>Branch</Table.Th><Table.Th>Status</Table.Th>{can && <Table.Th />}</Table.Tr></Table.Thead><Table.Tbody>
        {(users.data ?? []).map((u) => <Table.Tr key={u.id}><Table.Td>{u.name}</Table.Td><Table.Td>{u.phone}</Table.Td><Table.Td>{roleName[u.role]}</Table.Td><Table.Td>{branches.data?.find((b) => b.id === u.branchId)?.name ?? u.branchId ?? '—'}</Table.Td>
          <Table.Td>{u.active ? (u.mustSetPassword ? <StatusBadge color="orange">Password not set yet</StatusBadge> : <StatusBadge color="green">Active</StatusBadge>) : <StatusBadge color="gray">Deactivated</StatusBadge>}</Table.Td>
          {can && <Table.Td><Group gap="xs" justify="flex-end"><Button size="xs" variant="outline" onClick={() => setEdit({ ...u })}>Edit</Button>{u.role !== 'OWNER' && (u.active
            ? <Button size="xs" color="red" variant="light" onClick={() => confirmAction('Deactivate ' + u.name + '?', 'They can no longer sign in.', 'Deactivate', async () => { try { await patch('/users/' + u.id, { active: false }); ok(u.name + ' deactivated.'); refresh(); } catch (e) { fail(e); } })}>Deactivate</Button>
            : <Button size="xs" variant="default" onClick={async () => { try { await patch('/users/' + u.id, { active: true }); refresh(); } catch (e) { fail(e); } }}>Activate</Button>)}</Group></Table.Td>}</Table.Tr>)}
      </Table.Tbody></Table></Card>
      {edit && <Modal opened onClose={() => setEdit(null)} title={'Edit ' + (was?.name ?? edit.name)}><Stack>
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <TextInput label="Mobile" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.currentTarget.value })} />
        <Select label="Role" allowDeselect={false} disabled={self} description={self ? 'You cannot remove your own owner role.' : undefined} value={edit.role} onChange={(v) => setEdit({ ...edit, role: v ?? edit.role })} data={was?.role === 'OWNER' ? [{ value: 'OWNER', label: roleName.OWNER }, ...ROLES] : ROLES} />
        <Select label="Branch" placeholder="None" clearable={edit.role !== 'BRANCH_REP'} value={edit.branchId} onChange={(v) => setEdit({ ...edit, branchId: v })} data={options} />
        {signsOut && <Text size="xs" c="orange.8">{self ? 'You will have to sign in again shortly.' : `${was.name} will have to sign in again.`}</Text>}
        <Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button loading={saving} disabled={edit.name.trim().length < 2 || !edit.phone.trim() || (edit.role === 'BRANCH_REP' && !edit.branchId)} onClick={save}>Save</Button></Actions>
      </Stack></Modal>}
    </Stack>
  );
}

function Areas() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<any[]>('/setup/branches') });
  const [edit, setEdit] = useState<any>(null);
  const [prices, setPrices] = useState<string | null>(null);
  return (
    <Stack>
      {can && <Group justify="flex-end"><Button onClick={() => setEdit({ isNew: true, code: null, name: '', branchId: branches.data?.find((b) => !b.isMaster)?.id ?? null, riderId: null, deliveryDays: [], active: true })}>Add service area</Button></Group>}
      {(areas.data ?? []).map((a) => (
        <Card key={a.id}><Group justify="space-between">
          <div><Group gap="xs"><Text fw={600}>{a.name} · {a.branchName}</Text><StatusBadge color="gray">{a.id}</StatusBadge>{!a.active && <StatusBadge color="gray">Off</StatusBadge>}</Group><Text size="sm" c="dimmed">Delivery days: {a.deliveryDays.map((d: number) => DAYS[d]).join(', ') || 'none'} · Rider: {a.rider?.name ?? 'none'}</Text></div>
          <Actions>{can && <Button variant="outline" onClick={() => setEdit({ ...a, code: a.id, riderId: a.rider?.id ?? null })}>Edit</Button>}<Button variant="outline" onClick={() => setPrices(a.id)}>Prices</Button></Actions>
        </Group></Card>
      ))}
      {edit && <Modal opened onClose={() => setEdit(null)} title={edit.isNew ? 'Add service area' : 'Edit ' + edit.name}><Stack>
        <CodeField kind="areas" max={8} fixed isNew={!!edit.isNew} value={edit.code} onChange={(v) => setEdit({ ...edit, code: v })} />
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <Select label="Branch" allowDeselect={false} value={edit.branchId} onChange={(v) => setEdit({ ...edit, branchId: v })} data={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        <Select label="Rider" clearable value={edit.riderId} onChange={(v) => setEdit({ ...edit, riderId: v })} data={(users.data ?? []).filter((u) => u.role === 'RIDER' && u.active).map((u) => ({ value: u.id, label: u.name }))} />
        <span className="cb-label">Delivery days</span>
        <Group gap={6} role="group" aria-label="Delivery days">{DAYS.map((d, i) => <label key={d} className="cb-day"><input type="checkbox" checked={edit.deliveryDays.includes(i)} onChange={(e) => setEdit({ ...edit, deliveryDays: e.currentTarget.checked ? [...edit.deliveryDays, i].sort() : edit.deliveryDays.filter((x: number) => x !== i) })} />{d}</label>)}</Group>
        {!edit.isNew && <Checkbox label="On (its customers are on the delivery round)" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} />}
        <Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button disabled={!codeReady(edit.code) || edit.name.trim().length < 2 || !edit.branchId} onClick={async () => { const d = { name: edit.name, branchId: edit.branchId, riderId: edit.riderId, deliveryDays: edit.deliveryDays }; try { if (edit.isNew) { const r = await post('/setup/areas', { id: edit.code ?? undefined, ...d }); ok(`Added as ${r.id}. Set its prices next.`); } else { await patch('/setup/areas/' + edit.id, { ...d, active: edit.active }); ok('Saved.'); } setEdit(null); qc.invalidateQueries({ queryKey: ['areas'] }); } catch (e) { fail(e); } }}>Save</Button></Actions>
      </Stack></Modal>}
      {prices && <PriceSet kind="areas" id={prices} onClose={() => setPrices(null)} />}
    </Stack>
  );
}

/** Branches: their counter prices and water meter. */
function Branches() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<any[]>('/setup/branches') });
  const [edit, setEdit] = useState<any>(null);
  const [prices, setPrices] = useState<string | null>(null);
  return (
    <Stack>
      {can && <Group justify="flex-end"><Button onClick={() => setEdit({ isNew: true, code: null, name: '', hasMeter: true, meterStart: 0, meterLossPct: 2, active: true })}>Add branch</Button></Group>}
      {(branches.data ?? []).filter((b) => !b.isMaster).map((b) => (
        <Card key={b.id}><Group justify="space-between">
          <div><Group gap="xs"><Text fw={600}>{b.name}</Text><StatusBadge color="gray">{b.id}</StatusBadge>{!b.active && <StatusBadge color="gray">Off</StatusBadge>}</Group><Text size="sm" c="dimmed">{b.hasMeter ? `Water meter: up to ${Number(b.meterLossPct)}% difference accepted at the day close` : 'No water meter'}</Text></div>
          <Actions>{can && <Button variant="outline" onClick={() => setEdit({ ...b, code: b.id, meterLossPct: Number(b.meterLossPct) })}>Edit</Button>}<Button variant="outline" onClick={() => setPrices(b.id)}>Counter prices</Button></Actions>
        </Group></Card>
      ))}
      {edit && <Modal opened onClose={() => setEdit(null)} title={edit.isNew ? 'Add branch' : 'Edit ' + edit.name}><Stack>
        <CodeField kind="branches" max={8} fixed isNew={!!edit.isNew} value={edit.code} onChange={(v) => setEdit({ ...edit, code: v })} />
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <Checkbox label="Has a water meter (the rep reads it when closing the day)" checked={edit.hasMeter} onChange={(e) => setEdit({ ...edit, hasMeter: e.currentTarget.checked })} />
        {edit.hasMeter && <NumberInput label="Accepted meter difference (% of water sold)" description="Above this the rep must write a reason to close the day." min={0} max={100} decimalScale={2} value={edit.meterLossPct} onChange={(v) => setEdit({ ...edit, meterLossPct: Number(v) || 0 })} />}
        {edit.isNew && edit.hasMeter && <NumberInput label="Meter reading on the first day (L)" min={0} allowDecimal={false} thousandSeparator="," value={edit.meterStart} onChange={(v) => setEdit({ ...edit, meterStart: Number(v) || 0 })} />}
        {!edit.isNew && <Checkbox label="On" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} />}
        <Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button disabled={!codeReady(edit.code) || edit.name.trim().length < 2} onClick={async () => { const d = { name: edit.name, hasMeter: edit.hasMeter, meterLossPct: edit.meterLossPct }; try { if (edit.isNew) { const r = await post('/setup/branches', { id: edit.code ?? undefined, meterStart: edit.meterStart, ...d }); ok(`Added as ${r.id}. Set its counter prices next.`); } else { await patch('/setup/branches/' + edit.id, { ...d, active: edit.active }); ok('Saved.'); } setEdit(null); qc.invalidateQueries({ queryKey: ['branches'] }); } catch (e) { fail(e); } }}>Save</Button></Actions>
      </Stack></Modal>}
      {prices && <PriceSet kind="branches" id={prices} onClose={() => setPrices(null)} />}
    </Stack>
  );
}

function PriceSet({ kind, id, onClose }: { kind: 'areas' | 'branches'; id: string; onClose: () => void }) {
  const branch = kind === 'branches', can = useCanEdit();
  const q = useQuery({ queryKey: [kind + '-prices', id], queryFn: () => api(`/setup/${kind}/${id}/prices`) });
  const [draft, setDraft] = useState<Record<string, number> | null>(null);
  const [from, setFrom] = useState(todayPk());
  const products = useProducts().data ?? [], label = (k: string) => (k === 'DEP' ? 'Deposit / bottle' : products.find((p) => p.id === k)?.name ?? k);
  const offered = products.filter((p) => p.active && p.kind !== 'STORE' && (!branch || ['BOTTLE', 'OPEN_WATER'].includes(p.kind)));
  const cur: Record<string, number> = { ...Object.fromEntries(offered.map((p) => [p.id, 0])), ...q.data?.prices };
  const d = draft ?? cur;
  return (
    <Modal opened onClose={onClose} title={branch ? 'Counter prices · ' + id : 'Prices · area ' + id} size="lg"><Stack>
      {!can ? <Group>{Object.entries(q.data?.prices ?? {}).map(([k, v]: any) => <span key={k} className="cb-soft">{label(k)} <b>{pkr(v)}</b></span>)}{q.data && !Object.keys(q.data.prices).length && <Text size="sm" c="dimmed">No prices set.</Text>}</Group> : <>
      <SimpleGrid cols={{ base: 2, sm: 3 }}>{Object.entries(d).map(([k, v]: any) => <NumberInput key={k} label={label(k)} value={v} min={0} onChange={(x) => setDraft({ ...d, [k]: Number(x) || 0 })} />)}</SimpleGrid>
      <TextInput type="date" label="Effective from" value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
      <Text size="xs" c="dimmed">{branch ? "Refills at the branch. A customer's branch discount is taken off these. Bottles and caps are priced per service area." : 'New customers get these prices. Existing customers keep their own prices until you change them. New bottles and caps are the ones sold at the branch.'}</Text>
      <Actions><Button variant="default" onClick={onClose}>Cancel</Button><Button onClick={async () => { const changed = Object.fromEntries(Object.entries(d).filter(([k, v]) => cur[k] !== v)); if (!Object.keys(changed).length) return onClose(); try { await post(`/setup/${kind}/${id}/prices`, { effectiveFrom: from, prices: changed }); ok('Prices saved.'); onClose(); } catch (e) { fail(e); } }}>Save</Button></Actions></>}
      <Table mt="sm"><Table.Thead><Table.Tr><Table.Th>From</Table.Th><Table.Th>Product</Table.Th><Table.Th ta="right">Price</Table.Th></Table.Tr></Table.Thead><Table.Tbody>{(q.data?.history ?? []).map((h: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(h.effectiveFrom)}</Table.Td><Table.Td>{label(h.productId)}</Table.Td><Table.Td ta="right">{pkr(h.price)}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
    </Stack></Modal>
  );
}
