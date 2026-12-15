import { useState } from 'react';
import { Button, Group, NumberInput, Select, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { dateLabel, pkr, timeLabel } from '../format';
import { Card, DataTable, Page, StatusBadge, confirmAction, fail, ok } from '../components/ui';

const ST: Record<string, [string, string]> = { OPEN: ['Waiting', 'orange'], ACCEPTED: ['Accepted', 'green'], REJECTED: ['Rejected', 'red'], CANCELLED: ['Cancelled', 'gray'] };

export default function Handovers() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const list = useQuery({ queryKey: ['handovers'], queryFn: () => api<any[]>('/handovers') });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['handovers'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  return (
    <Page title="Handovers">
      {me!.role === 'ADMIN' && <SendCash done={refresh} />}
      <DataTable data={list.data ?? []} columns={[
        { header: 'Ref', accessorKey: 'ref' }, { header: 'From', accessorKey: 'from' }, { header: 'To', accessorKey: 'to' },
        { header: 'Amount', accessorKey: 'amount', cell: (c) => pkr(c.getValue()) },
        { header: 'Sent', accessorKey: 'createdAt', cell: (c) => dateLabel(c.getValue()) + ' ' + timeLabel(c.getValue()) },
        { header: 'Status', accessorKey: 'status', cell: (c) => { const h = c.row.original; const s = ST[h.status]; return <Stack gap={2}><StatusBadge color={s[1]}>{s[0]}{h.status === 'OPEN' ? ` · ${h.ageHours} h` : ''}</StatusBadge>{h.reason && <Text size="xs">{h.reason}</Text>}</Stack>; } },
        { header: '', id: 'actions', cell: (c) => { const h = c.row.original; return <Group gap="xs">
          {h.canAccept && <Button size="xs" onClick={async () => { try { await post(`/handovers/${h.id}/accept`); ok(h.ref + ' accepted.'); refresh(); } catch (e) { fail(e); } }}>Accept</Button>}
          {h.canAccept && <Button size="xs" color="red" variant="light" onClick={() => { let why = ''; confirmAction('Reject ' + h.ref + '?', <Stack><Text size="sm">The cash stays with {h.from}.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reject', async () => { try { await post(`/handovers/${h.id}/reject`, { reason: why }); ok('Rejected.'); refresh(); } catch (e) { fail(e); } }); }}>Reject</Button>}
          {h.canCancel && <Button size="xs" color="red" variant="light" onClick={() => confirmAction('Cancel this handover?', `${h.ref}. The cash stays with you.`, 'Cancel handover', async () => { try { await post(`/handovers/${h.id}/cancel`); ok('Cancelled.'); refresh(); } catch (e) { fail(e); } })}>Cancel</Button>}
        </Group>; } },
      ]} />
    </Page>
  );
}

export function SendCash({ done }: { done: () => void }) {
  const rec = useQuery({ queryKey: ['receivers'], queryFn: () => api<any[]>('/handovers/receivers') });
  const [to, setTo] = useState<string | null>(null);
  const [amount, setAmount] = useState<number>(0);
  const [note, setNote] = useState('');
  return (
    <Card>
      <Text fw={600} mb="xs">Hand over cash</Text>
      <Group align="flex-end" wrap="wrap">
        <Select label="To" value={to ?? rec.data?.[0]?.id ?? null} onChange={setTo} data={(rec.data ?? []).map((r) => ({ value: r.id, label: `${r.name} (${r.role === 'OWNER' ? 'Owner' : 'Admin'})` }))} />
        <NumberInput label="Amount (PKR)" value={amount} min={1} onChange={(x) => setAmount(Number(x) || 0)} />
        <TextInput label="Note" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <Button onClick={() => { const t = to ?? rec.data?.[0]?.id; const who = rec.data?.find((r) => r.id === t)?.name; confirmAction(`Hand over ${pkr(amount)} to ${who}?`, `It stays with you until ${who} accepts it.`, 'Hand over', async () => { try { await post('/handovers', { toUserId: t, amount, note: note || undefined }); ok('Sent. Waiting for acceptance.'); setAmount(0); setNote(''); done(); } catch (e) { fail(e); } }, false); }}>Hand over</Button>
      </Group>
    </Card>
  );
}
