import { SimpleGrid, Table, Text, Group, Button } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { pkr, roleName, dateLabel } from '../format';
import { Card, Page, Stat } from '../components/ui';

export default function Dashboard() {
  const { me } = useAuth();
  const nav = useNavigate();
  const { data: d } = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard'), refetchInterval: 60_000 });
  if (!d) return null;
  if (me!.role === 'ACCOUNTANT') return (
    <Page title="Dashboard"><SimpleGrid cols={{ base: 1, sm: 2 }}><Stat label="JazzCash" value={pkr(d.jazz)} /><Stat label="Bank" value={pkr(d.bank)} /><Stat label="Payment notices to check" value={d.paymentNotices} color={d.paymentNotices ? 'red' : undefined} /></SimpleGrid></Page>
  );
  const a = d.approvals;
  return (
    <Page title="Dashboard" actions={<Text c="dimmed">{dateLabel(d.date)}</Text>}>
      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
        <Stat label="Approvals waiting" value={a.total} color={a.total ? 'red' : undefined} sub={`${a.customers} customers · ${a.returns} bottle returns · ${a.noqr} no-QR · ${a.handovers} handovers · ${a.moves} balance moves · ${a.deactivations} deactivations · ${a.complaints} complaints`} />
        <Stat label="Today's stops" value={`${d.today.delivered} / ${d.today.stops}`} sub={`${d.today.pending} pending · ${d.today.notDelivered} not delivered`} />
        <Stat label="Cash collected today" value={pkr(d.today.cashCollected)} />
        {'jazz' in d ? <Stat label="JazzCash · Bank" value={pkr(d.jazz)} sub={'Bank ' + pkr(d.bank)} /> : <Stat label="No-QR cash to allocate" value={pkr(d.noqrCash)} />}
      </SimpleGrid>
      <Group><Button onClick={() => nav('/approvals')}>Open approvals</Button><Button variant="default" onClick={() => nav('/today')}>Today's activity</Button></Group>
      <Card>
        <Text fw={600} mb="xs">Cash with each person</Text>
        <Table>
          <Table.Thead><Table.Tr><Table.Th>Name</Table.Th><Table.Th>Role</Table.Th><Table.Th>Branch</Table.Th><Table.Th ta="right">Cash</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>{d.cash.map((c: any) => <Table.Tr key={c.userId}><Table.Td>{c.name}</Table.Td><Table.Td>{roleName[c.role]}</Table.Td><Table.Td>{c.branch ?? '—'}</Table.Td><Table.Td ta="right">{pkr(c.cash)}</Table.Td></Table.Tr>)}</Table.Tbody>
        </Table>
      </Card>
    </Page>
  );
}
