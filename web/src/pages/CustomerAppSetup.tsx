import { useState } from 'react';
import { Button, Checkbox, Group, Modal, MultiSelect, NumberInput, Select, SimpleGrid, Stack, Table, Text, TextInput, Textarea } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, del, patch, post } from '../api';
import { dateLabel, pkr, todayPk } from '../format';
import { Actions, Card, StatusBadge, confirmAction, fail, ok } from '../components/ui';
import { CodeField, codeReady, useCanEdit } from '../components/codes';
import { PhotoChange, PhotoField, Thumb, savePhoto } from '../components/photo';

const TYPES = [{ value: 'offer', label: 'Offer' }, { value: 'price', label: 'Price change' }, { value: 'notice', label: 'Notice' }];

/** Owner: banners on the customer home screen (customers cannot close them). */
export function Banners() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const list = useQuery({ queryKey: ['banners'], queryFn: () => api<any[]>('/banners') });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const [edit, setEdit] = useState<any>(null);
  const [photo, setPhoto] = useState<PhotoChange>(undefined);
  const [busy, setBusy] = useState(false);
  const open = (x: any) => { setPhoto(undefined); setEdit(x); };
  const save = async () => {
    setBusy(true);
    try {
      const { id, createdAt, photoUrl, ...d } = edit;
      const saved = id ? await patch('/banners/' + id, d) : await post('/banners', d);
      setEdit({ ...edit, id: saved.id }); // if the photo fails, saving again must not add a second one
      await savePhoto('/banners/' + saved.id, photo);
      ok('Saved.'); setEdit(null);
    } catch (e) { fail(e); }
    setBusy(false); qc.invalidateQueries({ queryKey: ['banners'] });
  };
  return (
    <Stack>
      {can && <Group justify="flex-end"><Button onClick={() => open({ title: '', message: '', type: 'offer', button: 'none', startDate: todayPk(), endDate: todayPk(), areaIds: [], sortOrder: (list.data?.length ?? 0) + 1, active: true })}>Add banner</Button></Group>}
      <Card flush><Table><Table.Thead><Table.Tr><Table.Th w={64}>Photo</Table.Th><Table.Th>Title</Table.Th>{!can && <Table.Th>Message</Table.Th>}<Table.Th>Type</Table.Th><Table.Th>Shows</Table.Th><Table.Th>Areas</Table.Th><Table.Th>On</Table.Th>{can && <Table.Th />}</Table.Tr></Table.Thead><Table.Tbody>
        {(list.data ?? []).map((b) => <Table.Tr key={b.id}><Table.Td><Thumb src={b.photoUrl} /></Table.Td><Table.Td>{b.title}</Table.Td>{!can && <Table.Td>{b.message}</Table.Td>}<Table.Td>{TYPES.find((t) => t.value === b.type)?.label}</Table.Td><Table.Td>{dateLabel(b.startDate)} – {dateLabel(b.endDate)}</Table.Td><Table.Td>{b.areaIds.length ? b.areaIds.join(', ') : 'All customers'}</Table.Td><Table.Td>{b.active ? <StatusBadge color="green">On</StatusBadge> : <StatusBadge color="gray">Off</StatusBadge>}</Table.Td>{can && <Table.Td ta="right"><Button size="xs" variant="outline" onClick={() => open(b)}>Edit</Button></Table.Td>}</Table.Tr>)}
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
        <PhotoField current={edit.photoUrl} value={photo} onChange={setPhoto} hint="Shown on the right side of the banner. A square or tall picture fits best." />
        <Group><NumberInput label="Order" value={edit.sortOrder} onChange={(v) => setEdit({ ...edit, sortOrder: Number(v) || 0 })} w={100} /><Checkbox mt="lg" label="On" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} /></Group>
        <Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></Actions>
      </Stack></Modal>}
    </Stack>
  );
}

/** Owner: store items (cash, points or both). One that was ever ordered is switched off, not deleted. */
export function StoreItems() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const list = useQuery({ queryKey: ['store-items'], queryFn: () => api<any[]>('/store/items') });
  const [edit, setEdit] = useState<any>(null);
  const [photo, setPhoto] = useState<PhotoChange>(undefined);
  const [busy, setBusy] = useState(false);
  const open = (x: any) => { setPhoto(undefined); setEdit(x); };
  const save = async () => {
    setBusy(true);
    try {
      const { id, createdAt, photoUrl, ...d } = edit;
      const body = { ...d, code: d.code ?? undefined };
      const saved = id ? await patch('/store/items/' + id, body) : await post('/store/items', body);
      setEdit({ ...edit, id: saved.id, code: saved.code }); // if the photo fails, saving again must not add a second one
      await savePhoto('/store/items/' + saved.id, photo);
      ok('Saved.'); setEdit(null);
    } catch (e) { fail(e); }
    setBusy(false); qc.invalidateQueries({ queryKey: ['store-items'] });
  };
  return (
    <Stack>
      {can && <Group justify="flex-end"><Button onClick={() => open({ code: null, name: '', description: '', pay: 'both', cashPrice: 0, points: 0, active: true, sortOrder: (list.data?.length ?? 0) + 1 })}>Add store item</Button></Group>}
      <Card flush><Table><Table.Thead><Table.Tr><Table.Th w={64}>Photo</Table.Th><Table.Th>Code</Table.Th><Table.Th>Item</Table.Th><Table.Th>Pay with</Table.Th><Table.Th ta="right">Cash</Table.Th><Table.Th ta="right">Points</Table.Th><Table.Th>On</Table.Th>{can && <Table.Th />}</Table.Tr></Table.Thead><Table.Tbody>
        {(list.data ?? []).map((i) => <Table.Tr key={i.id}><Table.Td><Thumb src={i.photoUrl} /></Table.Td><Table.Td>{i.code}</Table.Td><Table.Td>{i.name}{!can && i.description && <Text size="xs" c="dimmed">{i.description}</Text>}</Table.Td><Table.Td>{{ both: 'Cash or points', cash: 'Cash only', points: 'Points only' }[i.pay as string]}</Table.Td><Table.Td ta="right">{i.pay !== 'points' ? pkr(i.cashPrice) : '—'}</Table.Td><Table.Td ta="right">{i.pay !== 'cash' ? i.points : '—'}</Table.Td><Table.Td>{i.active ? <StatusBadge color="green">On</StatusBadge> : <StatusBadge color="gray">Off</StatusBadge>}</Table.Td>{can && <Table.Td><Group gap="xs" justify="flex-end"><Button size="xs" variant="outline" onClick={() => open(i)}>Edit</Button><Button size="xs" color="red" variant="light" onClick={() => confirmAction(`Delete ${i.name}?`, 'Only an item nobody ordered can be deleted. Otherwise switch it off.', 'Delete', async () => { try { await del('/store/items/' + i.id); ok('Deleted.'); qc.invalidateQueries({ queryKey: ['store-items'] }); } catch (e) { fail(e); } })}>Delete</Button></Group></Table.Td>}</Table.Tr>)}
      </Table.Tbody></Table></Card>
      {edit && <Modal opened onClose={() => setEdit(null)} title={edit.id ? 'Edit store item' : 'Add store item'}><Stack>
        <CodeField kind="store" isNew={!edit.id} value={edit.code} onChange={(v) => setEdit({ ...edit, code: v })} />
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <Textarea label="Description" value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.currentTarget.value })} />
        <Select label="Pay with" data={[{ value: 'both', label: 'Cash or points' }, { value: 'cash', label: 'Cash only' }, { value: 'points', label: 'Points only' }]} value={edit.pay} onChange={(v) => setEdit({ ...edit, pay: v })} />
        <Group grow><NumberInput label="Cash price (PKR)" value={edit.cashPrice} min={0} onChange={(v) => setEdit({ ...edit, cashPrice: Number(v) || 0 })} /><NumberInput label="Points" value={edit.points} min={0} onChange={(v) => setEdit({ ...edit, points: Number(v) || 0 })} /></Group>
        <PhotoField current={edit.photoUrl} value={photo} onChange={setPhoto} hint="A square picture fits best." />
        <Group><NumberInput label="Order" value={edit.sortOrder} onChange={(v) => setEdit({ ...edit, sortOrder: Number(v) || 0 })} w={100} /><Checkbox mt="lg" label="On (shown in the app)" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} /></Group>
        <Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} loading={busy} disabled={!codeReady(edit.code)}>Save</Button></Actions>
      </Stack></Modal>}
    </Stack>
  );
}
