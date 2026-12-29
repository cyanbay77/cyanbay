import { Anchor, Button, ScrollArea, SimpleGrid, Table, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { dateLabel, monthLabel, num, pkr, roleName, signed } from '../format';
import { Card, Page, R, Stat, Th } from '../components/ui';

const people = (n: number) => `${num(n)} customer${n === 1 ? '' : 's'}`;

export default function Dashboard() {
  const { me } = useAuth();
  const nav = useNavigate();
  const { data: d } = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard'), refetchInterval: 60_000 });
  const { data: f } = useQuery({ queryKey: ['dashboard', 'figures'], queryFn: () => api('/dashboard/figures'), refetchInterval: 60_000, enabled: me!.role !== 'ACCOUNTANT' });
  if (!d) return null;
  if (me!.role === 'ACCOUNTANT') return (
    <Page title="Dashboard"><SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}><Stat label="JazzCash" value={pkr(d.jazz)} /><Stat label="Bank" value={pkr(d.bank)} /><Stat label="Payment notices to check" value={d.paymentNotices} look={d.paymentNotices ? 'warn' : undefined} /><Stat label="Branch deposits to confirm" value={d.handovers} look={d.handovers ? 'warn' : undefined} /></SimpleGrid></Page>
  );
  const a = d.approvals;
  const waiting = [[a.customers, 'new customers'], [a.returns, 'bottle returns'], [a.noqr, 'no-QR sales'], [a.handovers, 'handovers'], [a.moves, 'balance moves'], [a.deactivations, 'deactivations'], [a.complaints, 'complaints']].filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(' · ');
  return (
    <Page title="Dashboard" actions={<Button variant="outline" onClick={() => nav('/today')}>Today's activity</Button>}>
      <Text size="xs" c="dimmed">{dateLabel(d.date)}</Text>
      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
        <Stat label="Approvals pending" value={a.total} look={a.total ? 'warn' : undefined} sub={waiting || 'Nothing is waiting'} link="Open approvals" to="/approvals" />
        <Stat label="Store orders pending" value={d.storeOrders} look={d.storeOrders ? 'warn' : undefined} sub={d.storeOrders ? 'To be delivered' : 'None waiting'} link="Open store orders" to="/store" />
        <Stat label="Cash in transit" value={f ? pkr(f.cashInTransit.amount) : '…'} sub={f && `${f.cashInTransit.count} handover${f.cashInTransit.count === 1 ? '' : 's'} not accepted yet`} link="Open handovers" to="/handovers" />
        <Stat label="Overdue handovers" value={f?.overdue ?? '…'} look={f?.overdue ? 'warn' : undefined} sub="Waiting for more than 24 hours" link="Open handovers" to="/handovers" />
        <Stat label="Today's sales" value={f ? pkr(f.sales.amount) : '…'} sub={f && `${f.sales.count} sale${f.sales.count === 1 ? '' : 's'} · ${num(f.sales.litres)} L`} link="Open litres sold" to="/reports/water" />
        <Stat label="Month to date profit" value={f ? 'PKR ' + signed(f.month.profit) : '…'} color={f?.month.profit < 0 ? 'red' : undefined} sub={f && `${monthLabel(f.month.month)} · sales ${pkr(f.month.sales)} · expenses ${pkr(f.month.expenses)}`} link="Open profit & loss" to="/reports/pnl" />
        <Stat label="Owed by customers" value={f ? pkr(f.owed.water.amount + f.owed.deposit.amount) : '…'} sub={f && <><div>Water {pkr(f.owed.water.amount)} · {people(f.owed.water.customers)}</div><div>Deposit due {pkr(f.owed.deposit.amount)} · {people(f.owed.deposit.customers)}</div></>} link="Open customer balances" to="/reports/balances" />
        <Stat label="Advances held" value={f ? pkr(f.advances.water.amount + f.advances.deposit.amount) : '…'} sub={f && <><div>Water advance {pkr(f.advances.water.amount)} · {people(f.advances.water.customers)}</div><div>Deposit refundable {pkr(f.advances.deposit.amount)} · {people(f.advances.deposit.customers)}</div></>} />
        <Stat label="Today's stops" value={`${d.today.delivered} / ${d.today.stops}`} sub={`${d.today.pending} pending · ${d.today.notDelivered} not delivered`} />
        <Stat label="Cash collected today" value={pkr(d.today.cashCollected)} sub={d.noqrCash ? `No-QR cash to allocate ${pkr(d.noqrCash)}` : undefined} />
      </SimpleGrid>
      {f && <Card flush>
        <div className="cb-card-head">
        <Text fw={600} fz={15}>Cash and bottles by holder now</Text>
        <Text size="xs" c="dimmed">Without what has been sent and not accepted yet; that is in the "In transit" row.</Text>
        </div>
        <ScrollArea><Table miw={620}>
          <Table.Thead><Table.Tr><Th>Holder</Th><Th right>Cash (PKR)</Th>{f.products.map((p: any) => <Th key={p.id} right>{p.name}</Th>)}</Table.Tr></Table.Thead>
          <Table.Tbody>
            {f.holders.map((h: any, i: number) => <Table.Tr key={i}>
              <Table.Td>{h.code ? <Anchor component={Link} to={'/ledgers?code=' + encodeURIComponent(h.code)} size="sm">{h.name}</Anchor> : h.name}{h.role && <Text span size="xs" c="dimmed"> · {roleName[h.role]}{h.role === 'BRANCH_REP' && h.branch ? ' · ' + h.branch : ''}</Text>}{h.transit > 0 && <Text size="xs" c="orange.8">{pkr(h.transit)} sent, in transit</Text>}</Table.Td>
              <Table.Td ta="right" fw={600} c={h.cash < 0 ? 'red.7' : undefined} style={{ whiteSpace: 'nowrap' }}>{h.cash == null ? '–' : signed(h.cash)}</Table.Td>
              {f.products.map((p: any, k: number) => <R key={p.id} c={h.stock ? undefined : 'dimmed'}>{h.stock ? num(h.stock[p.id]) : k === 0 && h.stockNote ? <Text size="xs">{h.stockNote}</Text> : '–'}</R>)}
            </Table.Tr>)}
            <Table.Tr c="dimmed" className="cb-opening"><Table.Td>In transit (handovers not yet accepted)</Table.Td><R>{num(f.inTransit.cash)}</R>{f.products.map((p: any) => <R key={p.id}>{num(f.inTransit.stock[p.id])}</R>)}</Table.Tr>
            <Table.Tr className="cb-total"><Table.Td>Total</Table.Td><R b>{signed(f.total.cash)}</R>{f.products.map((p: any) => <R key={p.id} b>{num(f.total.stock[p.id])}</R>)}</Table.Tr>
          </Table.Tbody>
        </Table></ScrollArea>
      </Card>}
    </Page>
  );
}
