import { RepMeter } from './Rep';
import { useState } from 'react';
import { Alert, Button, Group, NumberInput, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { dateLabel, pkr, timeLabel, todayPk } from '../format';
import { Card, Page, StatusBadge, confirmAction, fail, ok } from '../components/ui';

const REASONS = [{ value: 'not-home', label: 'Customer not at home' }, { value: 'not-needed', label: 'Customer did not need water today' }, { value: 'other', label: 'Other (write the reason)' }];

/** Each role closes its own day; closing locks its entries. Only the owner reopens. */
export default function DayClose() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const today = todayPk();
  const status = useQuery({ queryKey: ['close-status'], queryFn: () => api('/day-close/status') });
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/ledger/accounts') });
  const route = useQuery({ queryKey: ['route', today], queryFn: () => api('/rider/route'), enabled: me!.role === 'ADMIN' });
  const [counts, setCounts] = useState<Record<string, number | ''>>({});
  const refresh = () => ['close-status', 'route', 'accounts', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const mine = status.data?.rows.find((r: any) => r.mine);
  const bal = (code: string) => accounts.data?.find((a) => a.code === code)?.balance ?? 0;
  const pending = (route.data?.stops ?? []).filter((s: any) => s.status === 'pending');
  const close = () => confirmAction(`Close ${dateLabel(today)}?`, 'Your entries for the day are locked. Only the owner can reopen.', 'Close day', async () => {
    try { const r = await post('/day-close', { date: today, counts }); ok(`Day closed.${r.shortage ? ` Cash difference ${pkr(r.shortage)} ${r.shortage < 0 ? 'short' : 'over'} went to the shortage register.` : ''}`); refresh(); } catch (e) { fail(e); }
  }, false);
  return (
    <Page title="Day close">
      {me!.role === 'BRANCH_REP' && <RepMeter />}
      <Card>
        <Group justify="space-between"><Text fw={600}>{dateLabel(today)} · {me!.name}</Text>{mine?.closed ? <StatusBadge color="green">Closed {timeLabel(mine.closedAt)}</StatusBadge> : <StatusBadge color="orange">Still open</StatusBadge>}</Group>
        {mine?.reopenReason && <Text size="sm" c="orange">Reopened by the owner: {mine.reopenReason}</Text>}
        {!mine?.closed && <Stack mt="md">
          {me!.role === 'ACCOUNTANT' && <Table><Table.Thead><Table.Tr><Table.Th /><Table.Th ta="right">As per the books</Table.Th><Table.Th ta="right">As per the statement</Table.Th></Table.Tr></Table.Thead><Table.Tbody>
            {['jazz', 'bank'].map((k) => <Table.Tr key={k}><Table.Td>{k === 'jazz' ? 'JazzCash' : 'Bank'}</Table.Td><Table.Td ta="right">{pkr(bal(k))}</Table.Td><Table.Td ta="right"><NumberInput value={counts[k] ?? ''} onChange={(x) => setCounts({ ...counts, [k]: x === '' ? '' : Number(x) })} min={0} /></Table.Td></Table.Tr>)}
          </Table.Tbody></Table>}
          {me!.role === 'BRANCH_REP' && <Group align="flex-end"><Text>Cash as per the books: <b>{pkr(bal('cash:' + me!.id))}</b></Text><NumberInput label="Cash counted" value={counts.cash ?? ''} min={0} onChange={(x) => setCounts({ ...counts, cash: x === '' ? '' : Number(x) })} /></Group>}
          {me!.role === 'ADMIN' && <>
            {pending.length > 0 && <Alert color="orange" title={`${pending.length} planned stop${pending.length > 1 ? 's' : ''} not delivered`}>Record the reason for each before closing. Customers are alerted when you close the day.</Alert>}
            {pending.map((s: any) => <Undelivered key={s.customer.id} s={s} done={refresh} />)}
          </>}
          <Group><Button onClick={close}>Close the day</Button></Group>
        </Stack>}
      </Card>
      {(me!.role === 'OWNER' || me!.role === 'ADMIN') && <Card>
        <Text fw={600} mb="xs">Everyone's close today</Text>
        <Table><Table.Tbody>{(status.data?.rows ?? []).map((r: any) => <Table.Tr key={r.role}><Table.Td>{r.name}</Table.Td><Table.Td>{r.closed ? <StatusBadge color="green">Closed {timeLabel(r.closedAt)}</StatusBadge> : r.reopenedAt ? <StatusBadge color="orange">Reopened · {r.reopenReason}</StatusBadge> : <StatusBadge color="gray">Open</StatusBadge>}</Table.Td>
          <Table.Td>{me!.role === 'OWNER' && r.closed && <Button size="xs" variant="light" color="red" onClick={() => { let why = ''; confirmAction(`Reopen ${r.name}'s day?`, <Stack><Text size="sm">Their entries for {dateLabel(today)} can be changed again. The reason is saved in the audit trail.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reopen', async () => { try { await post('/day-close/reopen', { role: r.role, date: today, reason: why }); ok('Reopened.'); refresh(); } catch (e) { fail(e); } }); }}>Reopen</Button>}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
      </Card>}
    </Page>
  );
}

function Undelivered({ s, done }: { s: any; done: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [text, setText] = useState('');
  return (
    <Group align="flex-end" wrap="wrap">
      <div style={{ minWidth: 220 }}><Text fw={600} size="sm">{s.customer.name} · {s.customer.number}</Text><Text size="xs" c="dimmed">{s.kind === 'offday' ? 'Off-day booking' : 'Planned delivery'} · {s.customer.area}</Text></div>
      <Select placeholder="Reason not delivered" data={REASONS} value={code} onChange={setCode} />
      {code === 'other' && <TextInput placeholder="Write the reason" value={text} onChange={(e) => setText(e.currentTarget.value)} />}
      <Button variant="default" disabled={!code} onClick={async () => { try { await post('/visits', { customerId: s.customer.id, code, reason: code === 'other' ? text : undefined, offDayBookingId: s.offDay?.id }); ok('Saved.'); done(); } catch (e) { fail(e); } }}>Save</Button>
    </Group>
  );
}
