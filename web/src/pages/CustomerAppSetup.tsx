import { useState } from 'react';
import { Button, Checkbox, Group, Modal, MultiSelect, NumberInput, Select, SimpleGrid, Stack, Table, Text, TextInput, Textarea } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, patch, post } from '../api';
import { dateLabel, pkr, todayPk } from '../format';
import { Card, StatusBadge, fail, ok } from '../components/ui';

const TYPES = [{ value: 'offer', label: 'Offer' }, { value: 'price', label: 'Price change' }, { value: 'notice', label: 'Notice' }];

/** Owner: banners on the customer home screen (customers cannot close them). */
export function Banners() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['banners'], queryFn: () => api<any[]>('/banners') });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const [edit, setEdit] = useState<any>(null);
  const save = async () => { try { const { id, createdAt, ...d } = edit; id ? await patch('/banners/' + id, d) : await post('/banners', d); ok('Saved.'); setEdit(null); qc.invalidateQueries({ queryKey: ['banners'] }); } catch (e) { fail(e); } };
  return (
    <Stack>
      <Group><Button onClick={() => setEdit({ title: '', message: '', type: 'offer', button: 'none', startDate: todayPk(), endDate: todayPk(), areaIds: [], sortOrder: (list.data?.length ?? 0) + 1, active: true })}>Add banner</Button></Group>
      <Card><Table><Table.Thead><Table.Tr><Table.Th>Title</Table.Th><Table.Th>Type</Table.Th><Table.Th>Shows</Table.Th><Table.Th>Areas</Table.Th><Table.Th>On</Table.Th><Table.Th /></Table.Tr></Table.Thead><Table.Tbody>
        {(list.data ?? []).map((b) => <Table.Tr key={b.id}><Table.Td>{b.title}</Table.Td><Table.Td>{TYPES.find((t) => t.value === b.type)?.label}</Table.Td><Table.Td>{dateLabel(b.startDate)} – {dateLabel(b.endDate)}</Table.Td><Table.Td>{b.areaIds.length ? b.areaIds.join(', ') : 'All customers'}</Table.Td><Table.Td>{b.active ? <StatusBadge color="green">On</StatusBadge> : <StatusBadge color="gray">Off</StatusBadge>}</Table.Td><Table.Td><Button size="xs" variant="default" onClick={() => setEdit(b)}>Edit</Button></Table.Td></Table.Tr>)}
      </Table.Tbody></Table></Card>
      {edit && <Modal opened onClose={() => setEdit(null)} title={edit.id ? 'Edit banner' : 'Add banner'} size="lg"><Stack>
        <TextInput label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.currentTarget.value })} />
        <Textarea label="Message" value={edit.message} onChange={(e) => setEdit({ ...edit, message: e.currentTarget.value })} />
        <SimpleGrid cols={2}>
          <Select label="Type" data={TYPES} value={edit.type} onChange={(v) => setEdit({ ...edit, type: v })} />
          <Select label="Button" data={[{ value: 'none', label: 'No button' }, { value: 'store', label: 'Open Store' }, { value: 'prices', label: 'See my prices' }]} value={edit.button} onChange={(v) => setEdit({ ...edit, button: v })} />
          <TextInput type="date" label="Start (Pakistan time)" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.currentTarget.value })} />
          <TextInput type="date" label="End" value={edit.endDate} onChange={(e) => setEdit({ ...edit, endDate: e.currentTarget.value })} />
        </SimpleGrid>
        <MultiSelect label="Service areas (empty = all customers)" data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} value={edit.areaIds} onChange={(v) => setEdit({ ...edit, areaIds: v })} />
        <TextInput label="Picture address (optional)" value={edit.photoUrl ?? ''} onChange={(e) => setEdit({ ...edit, photoUrl: e.currentTarget.value || undefined })} />
        <Group><NumberInput label="Order" value={edit.sortOrder} onChange={(v) => setEdit({ ...edit, sortOrder: Number(v) || 0 })} w={100} /><Checkbox mt="lg" label="On" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} /></Group>
        <Group><Button onClick={save}>Save</Button><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button></Group>
      </Stack></Modal>}
    </Stack>
  );
}

/** Owner: store items (cash, points or both; switch off instead of deleting) and the loyalty rate. */
export function StoreItems() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['store-items'], queryFn: () => api<any[]>('/store/items') });
  const rules = useQuery({ queryKey: ['loyalty'], queryFn: () => api<any[]>('/loyalty/rules') });
  const [edit, setEdit] = useState<any>(null);
  const [rate, setRate] = useState<{ per19: number; from: string }>({ per19: 1, from: todayPk() });
  const save = async () => { try { const { id, createdAt, ...d } = edit; id ? await patch('/store/items/' + id, d) : await post('/store/items', d); ok('Saved.'); setEdit(null); qc.invalidateQueries({ queryKey: ['store-items'] }); } catch (e) { fail(e); } };
  return (
    <Stack>
      <Card><Text fw={600}>Loyalty points</Text><Text size="sm" c="dimmed">Now: {rules.data?.[0]?.per19 ?? 0} points per 19L bottle. Points last 12 months and are spent only in the store.</Text>
        <Group align="flex-end" mt="xs"><NumberInput label="Points per 19L" value={rate.per19} min={0} onChange={(v) => setRate({ ...rate, per19: Number(v) || 0 })} /><TextInput type="date" label="From" value={rate.from} onChange={(e) => setRate({ ...rate, from: e.currentTarget.value })} /><Button onClick={async () => { try { await post('/loyalty/rules', { effectiveFrom: rate.from, per19: rate.per19 }); ok('Saved.'); qc.invalidateQueries({ queryKey: ['loyalty'] }); } catch (e) { fail(e); } }}>Save</Button></Group></Card>
      <Group><Button onClick={() => setEdit({ name: '', description: '', pay: 'both', cashPrice: 0, points: 0, active: true, sortOrder: (list.data?.length ?? 0) + 1 })}>Add store item</Button></Group>
      <Card><Table><Table.Thead><Table.Tr><Table.Th>Item</Table.Th><Table.Th>Pay with</Table.Th><Table.Th ta="right">Cash</Table.Th><Table.Th ta="right">Points</Table.Th><Table.Th>On</Table.Th><Table.Th /></Table.Tr></Table.Thead><Table.Tbody>
        {(list.data ?? []).map((i) => <Table.Tr key={i.id}><Table.Td>{i.name}</Table.Td><Table.Td>{{ both: 'Cash or points', cash: 'Cash only', points: 'Points only' }[i.pay as string]}</Table.Td><Table.Td ta="right">{i.pay !== 'points' ? pkr(i.cashPrice) : '—'}</Table.Td><Table.Td ta="right">{i.pay !== 'cash' ? i.points : '—'}</Table.Td><Table.Td>{i.active ? <StatusBadge color="green">On</StatusBadge> : <StatusBadge color="gray">Off</StatusBadge>}</Table.Td><Table.Td><Button size="xs" variant="default" onClick={() => setEdit(i)}>Edit</Button></Table.Td></Table.Tr>)}
      </Table.Tbody></Table></Card>
      {edit && <Modal opened onClose={() => setEdit(null)} title={edit.id ? 'Edit store item' : 'Add store item'}><Stack>
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <Textarea label="Description" value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.currentTarget.value })} />
        <Select label="Pay with" data={[{ value: 'both', label: 'Cash or points' }, { value: 'cash', label: 'Cash only' }, { value: 'points', label: 'Points only' }]} value={edit.pay} onChange={(v) => setEdit({ ...edit, pay: v })} />
        <Group grow><NumberInput label="Cash price (PKR)" value={edit.cashPrice} min={0} onChange={(v) => setEdit({ ...edit, cashPrice: Number(v) || 0 })} /><NumberInput label="Points" value={edit.points} min={0} onChange={(v) => setEdit({ ...edit, points: Number(v) || 0 })} /></Group>
        <TextInput label="Picture address (optional)" value={edit.photoUrl ?? ''} onChange={(e) => setEdit({ ...edit, photoUrl: e.currentTarget.value || undefined })} />
        <Group><NumberInput label="Order" value={edit.sortOrder} onChange={(v) => setEdit({ ...edit, sortOrder: Number(v) || 0 })} w={100} /><Checkbox mt="lg" label="On (shown in the app)" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} /></Group>
        <Group><Button onClick={save}>Save</Button><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button></Group>
      </Stack></Modal>}
    </Stack>
  );
}
