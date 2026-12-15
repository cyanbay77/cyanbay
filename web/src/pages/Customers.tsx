import { useState } from 'react';
import { Button, Group, Modal, Select, Stack, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { pkr, waterText } from '../format';
import { DataTable, Page, StatusBadge, downloadCsv, fail, ok } from '../components/ui';

export const STATUS: Record<string, [string, string]> = { PENDING: ['Waiting for approval', 'orange'], ACTIVE: ['Active', 'green'], DEACTIVATION_REQUESTED: ['Deactivation requested', 'red'], DEACTIVATED: ['Deactivated', 'gray'], REJECTED: ['Rejected', 'red'] };

export default function Customers() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { me } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const { data } = useQuery({ queryKey: ['customers', q, status, area], queryFn: () => api('/customers', { query: { q, status, areaId: area, take: 500 } }) });
  const rows = data?.rows ?? [];
  return (
    <Page title="Customers" actions={<Group><Button variant="default" onClick={() => downloadCsv('customers', rows.map((c: any) => ({ number: c.number, name: c.name, phone: c.phone, area: c.area?.name ?? '', status: c.status, water_balance: c.balance, credit_limit: c.creditLimit })))}>Export CSV</Button><Button onClick={() => setAdding(true)}>Add customer</Button></Group>}>
      <Group wrap="wrap">
        <TextInput placeholder="Name, CB number, mobile" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <Select placeholder="All statuses" clearable value={status} onChange={setStatus} data={Object.entries(STATUS).map(([v, [label]]) => ({ value: v, label }))} />
        <Select placeholder="All areas" clearable value={area} onChange={setArea} data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      </Group>
      <DataTable data={rows} search={false} onRow={(c: any) => nav('/customers/' + c.id)} columns={[
        { header: 'Number', accessorKey: 'number' }, { header: 'Name', accessorKey: 'name' }, { header: 'Mobile', accessorKey: 'phone' },
        { header: 'Area', accessorFn: (c: any) => c.area?.name ?? 'Not set' },
        { header: 'Status', accessorKey: 'status', cell: (c) => { const s = STATUS[c.getValue()]; return <StatusBadge color={s[1]}>{s[0]}</StatusBadge>; } },
        { header: 'Water bill', accessorKey: 'balance', cell: (c) => waterText(c.getValue()) },
        { header: 'Credit limit', accessorKey: 'creditLimit', cell: (c) => pkr(c.getValue()) },
      ]} />
      {adding && <AddCustomer areas={areas.data ?? []} owner={me!.role === 'OWNER'} onClose={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['customers'] }); }} />}
    </Page>
  );
}

function AddCustomer({ areas, owner, onClose }: { areas: any[]; owner: boolean; onClose: () => void }) {
  const [f, setF] = useState({ name: '', phone: '', address: '', areaId: areas[0]?.id ?? '' });
  return (
    <Modal opened onClose={onClose} title="Add customer">
      <Stack>
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <TextInput label="Mobile" value={f.phone} onChange={(e) => setF({ ...f, phone: e.currentTarget.value })} />
        <TextInput label="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.currentTarget.value })} />
        <Select label="Service area" value={f.areaId} onChange={(v) => setF({ ...f, areaId: v ?? '' })} data={areas.map((a) => ({ value: a.id, label: a.name }))} />
        <Button onClick={async () => { try { const c = await post('/customers', f); ok(`${c.name} added as ${c.number}${owner ? '.' : '. Waiting for owner approval.'}`); onClose(); } catch (e) { fail(e); } }}>Save</Button>
      </Stack>
    </Modal>
  );
}
