import { useState } from 'react';
import { Button, Group, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { custLabel, dateLabel, pkr, timeLabel } from '../format';
import { DataTable, Page, StatusBadge, confirmAction, downloadCsv, fail, ok } from '../components/ui';

/** Store orders: deliver (confirm) or cancel with a reason the customer sees. */
export default function Store() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('OPEN');
  const { data = [] } = useQuery({ queryKey: ['store-orders', status], queryFn: () => api<any[]>('/store/orders', { query: { status: status === 'ALL' ? undefined : status } }) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['store-orders'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  return (
    <Page title="Store orders" actions={<Button variant="outline" onClick={() => downloadCsv('store-orders', data.map((o) => ({ ref: o.ref, ordered: o.orderedOn, customer: custLabel(o.customer), area: o.customer.area, rider: o.customer.rider, item: o.item, pay: o.pay, cash: o.cash, points: o.points, status: o.label, cancel_by: o.cancelBy })))}>Export CSV</Button>}>
      <SegmentedControl value={status} onChange={setStatus} data={[{ value: 'OPEN', label: 'Pending' }, { value: 'DELIVERED', label: 'Delivered' }, { value: 'CANCELLED', label: 'Cancelled' }, { value: 'ALL', label: 'All' }]} />
      <DataTable data={data} columns={[
        { header: 'Order', accessorKey: 'ref' }, { header: 'Ordered', accessorKey: 'orderedOn', cell: (c) => dateLabel(c.getValue()) },
        { header: 'Customer', accessorFn: (o: any) => custLabel(o.customer) }, { header: 'Area · rider', accessorFn: (o: any) => `${o.customer.area ?? '—'} · ${o.customer.rider ?? '—'}` },
        { header: 'Item', accessorKey: 'item' }, { header: 'Pay', accessorFn: (o: any) => (o.pay === 'points' ? o.points + ' points' : pkr(o.cash)) },
        { header: 'Status', accessorKey: 'label', cell: (c) => { const o = c.row.original as any; return <Stack gap={3} align="flex-start"><StatusBadge color={o.state === 'delivered' ? 'green' : o.state === 'cancelled' ? 'red' : 'orange'}>{o.label}</StatusBadge>{o.status === 'OPEN' && <Text size="xs" c="dimmed">Customer can cancel until {dateLabel(o.cancelBy)}</Text>}{o.settledAt && <Text size="xs" c="dimmed">{dateLabel(o.settledAt)} {timeLabel(o.settledAt)} · {o.settledBy}</Text>}{o.cancelReason && <Text size="xs" c="red">{o.cancelReason}</Text>}</Stack>; } },
        { header: '', id: 'act', cell: (c) => { const o = c.row.original as any; return o.status === 'OPEN' && <Group gap="xs" justify="flex-end">
          <Button size="xs" onClick={() => confirmAction(`Mark ${o.ref} delivered?`, `${o.item} to ${o.customer.name}. ${o.pay === 'cash' ? pkr(o.cash) + ' is added to the water bill.' : o.points + ' points are used.'}`, 'Delivered', async () => { try { await post(`/store/orders/${o.id}/deliver`); ok(o.ref + ' delivered.'); refresh(); } catch (e) { fail(e); } }, false)}>Delivered</Button>
          <Button size="xs" color="red" variant="light" onClick={() => { let why = ''; confirmAction(`Cancel ${o.ref}?`, <Stack><Text size="sm">The customer sees the reason.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Cancel order', async () => { try { await post(`/store/orders/${o.id}/cancel`, { reason: why }); ok('Cancelled.'); refresh(); } catch (e) { fail(e); } }); }}>Cancel</Button>
        </Group>; } },
      ]} />
    </Page>
  );
}
