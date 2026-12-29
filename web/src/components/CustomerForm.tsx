import { useState } from 'react';
import { Button, Center, Loader, Modal, NumberInput, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, patch, post } from '../api';
import { useAuth } from '../auth';
import TemporaryPassword, { TempPassword } from './TemporaryPassword';
import { Actions, confirmAction, fail, ok } from './ui';

/** The sales people in use, plus the one already chosen. */
const salesOptions = (people: any[], current?: string | null) => people.filter((p) => p.active || p.id === current).map((p) => ({ value: p.id, label: p.name }));
const digits = (s: string) => s.replace(/\D/g, '').replace(/^92(?=\d{10}$)/, '0').replace(/^(?=3\d{9}$)/, '0');

/** Adds a customer, or (with an id) edits one. Both show the same fields. */
export default function CustomerForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const owner = useAuth().me!.role === 'OWNER';
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const people = useQuery({ queryKey: ['sales-people'], queryFn: () => api<any[]>('/setup/sales-people') });
  const c = useQuery({ queryKey: ['customer', id], queryFn: () => api(`/customers/${id}`), enabled: !!id });
  const [temp, setTemp] = useState<TempPassword | null>(null);
  if (temp) return <TemporaryPassword t={temp} onClose={onClose} />;
  const ready = areas.data && people.data && (!id || c.data);
  return (
    <Modal opened onClose={onClose} title={id ? 'Edit customer' : 'Add customer'} size="lg">
      {ready ? <Fields x={id ? c.data : null} areas={areas.data!.filter((a) => owner || !a.isMaster)} people={people.data!} owner={owner} onClose={onClose} onTemp={setTemp} />
        : c.error || areas.error || people.error ? <Text c="red">{(c.error || areas.error || people.error)!.message}</Text> : <Center p="lg"><Loader size="sm" /></Center>}
    </Modal>
  );
}

function Fields({ x, areas, people, owner, onClose, onTemp }: { x: any; areas: any[]; people: any[]; owner: boolean; onClose: () => void; onTemp: (t: TempPassword) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: x?.name ?? '', phone: x?.phone ?? '', address: x?.address ?? '', idn: x?.idn ?? '', salesPersonId: (x?.salesPerson?.id ?? null) as string | null, areaId: (x ? x.area?.id ?? null : areas[0]?.id ?? null) as string | null, creditLimit: (x?.creditLimit ?? 5000) as number, overpayLimit: (x?.overpayLimit ?? 5000) as number });
  const [saving, setSaving] = useState(false);
  const moved = !!x && digits(f.phone) !== x.phone;
  const save = async () => {
    setSaving(true);
    const { creditLimit, overpayLimit, ...base } = f, body = { ...base, areaId: f.areaId ?? undefined, ...(owner ? { creditLimit, overpayLimit } : {}) };
    try {
      if (x) {
        await patch('/customers/' + x.id, body);
        ok('Saved.');
        ['customer', 'cprices', 'stmt'].forEach((k) => qc.invalidateQueries({ queryKey: [k, x.id] }));
        qc.invalidateQueries({ queryKey: ['customers'] });
        onClose();
      } else {
        const c = await post('/customers', { ...body, idn: f.idn || undefined, salesPersonId: f.salesPersonId ?? undefined });
        ok(`${c.name} added as ${c.number}${owner ? '.' : '. Waiting for owner approval.'}`);
        qc.invalidateQueries({ queryKey: ['customers'] });
        if (c.temporaryPassword) onTemp(c); else onClose();
      }
    } catch (e) { fail(e); }
    setSaving(false);
  };
  const submit = () => (moved ? confirmAction('Change the mobile number?', `${x.name} signs in to the app with ${f.phone} from now on, with the same password. Devices signed in now are signed out.`, 'Change number', save, false) : save());
  return (
    <Stack>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput label="Customer ID" disabled value={x?.number ?? 'Generated automatically'} />
        <TextInput label="IDN (optional)" value={f.idn} onChange={(e) => setF({ ...f, idn: e.currentTarget.value })} />
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <TextInput label="Mobile" description={moved ? 'The customer signs in to the app with this number.' : undefined} inputWrapperOrder={['label', 'input', 'description', 'error']} value={f.phone} onChange={(e) => setF({ ...f, phone: e.currentTarget.value })} />
      </SimpleGrid>
      <TextInput label="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.currentTarget.value })} />
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Select label="Sales person" placeholder="Not set" clearable value={f.salesPersonId} onChange={(v) => setF({ ...f, salesPersonId: v })} data={salesOptions(people, x?.salesPerson?.id)} />
        <Select label="Service area" allowDeselect={false} description={x && f.areaId !== (x.area?.id ?? null) ? 'Prices stay as they are.' : undefined} inputWrapperOrder={['label', 'input', 'description', 'error']} value={f.areaId} onChange={(v) => setF({ ...f, areaId: v })} data={areas.map((a) => ({ value: a.id, label: a.name }))} />
        {owner && <>
          <NumberInput label="Credit limit (PKR)" description="No branch sale while he owes more than this." inputWrapperOrder={['label', 'input', 'description', 'error']} min={0} allowDecimal={false} value={f.creditLimit} onChange={(v) => setF({ ...f, creditLimit: Number(v) || 0 })} />
          <NumberInput label="Extra cash the branch may take (PKR)" description="Over and above the bill. It is kept as his advance." inputWrapperOrder={['label', 'input', 'description', 'error']} min={0} allowDecimal={false} value={f.overpayLimit} onChange={(v) => setF({ ...f, overpayLimit: Number(v) || 0 })} />
        </>}
      </SimpleGrid>
      {owner && !x && <Text size="xs" c="dimmed">After saving you get a temporary password to give to the customer. No SMS is needed.</Text>}
      <Actions><Button variant="default" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={f.name.trim().length < 2 || !f.phone.trim() || (!x && !f.areaId)} onClick={submit}>Save</Button></Actions>
    </Stack>
  );
}
