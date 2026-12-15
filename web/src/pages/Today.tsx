import { useState } from 'react';
import { Button, Group, SegmentedControl, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { pkr, timeLabel, todayPk, waterText } from '../format';
import { Card, Empty, Page, StatusBadge } from '../components/ui';

/** Customers planned today (by service-area day) plus off-day bookings. Pending on top in red, delivered below in green, in delivery-time order. */
export default function Today() {
  const [date, setDate] = useState(todayPk());
  const [status, setStatus] = useState('all');
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const { data } = useQuery({ queryKey: ['route', date], queryFn: () => api('/rider/route', { query: { date } }), refetchInterval: 30_000 });
  const stops = (data?.stops ?? []).filter((s: any) => (status === 'all' || s.status === status) && (kind === 'all' || s.kind === kind) && (!q || (s.customer.name + s.customer.number + (s.customer.phone ?? '')).toLowerCase().includes(q.toLowerCase())));
  const all = data?.stops ?? [];
  return (
    <Page title="Today's activity" actions={<Group><Button component={Link} to={`/map?date=${date}`} variant="default">Show on map</Button><TextInput type="date" value={date} onChange={(e) => setDate(e.currentTarget.value)} /></Group>}>
      <SimpleGrid cols={{ base: 2, sm: 4 }}>
        <Card><Text c="dimmed" size="sm">Stops</Text><Text fw={700} fz={22}>{all.length}</Text></Card>
        <Card><Text c="dimmed" size="sm">Pending</Text><Text fw={700} fz={22} c="red">{all.filter((s: any) => s.status === 'pending').length}</Text></Card>
        <Card><Text c="dimmed" size="sm">Delivered</Text><Text fw={700} fz={22} c="green">{all.filter((s: any) => s.status === 'delivered').length}</Text></Card>
        <Card><Text c="dimmed" size="sm">Not delivered</Text><Text fw={700} fz={22} c="orange">{all.filter((s: any) => s.status === 'not-delivered').length}</Text></Card>
      </SimpleGrid>
      <Group wrap="wrap">
        <SegmentedControl value={status} onChange={setStatus} data={[{ value: 'all', label: 'All' }, { value: 'pending', label: 'Pending' }, { value: 'delivered', label: 'Delivered' }, { value: 'not-delivered', label: 'Not delivered' }]} />
        <SegmentedControl value={kind} onChange={setKind} data={[{ value: 'all', label: 'All types' }, { value: 'planned', label: 'Planned' }, { value: 'offday', label: 'Off-day' }]} />
        <TextInput placeholder="Search name, number, mobile" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
      </Group>
      <Stack gap="xs">
        {stops.map((s: any) => (
          <Card key={s.customer.id + s.kind} p="sm">
            <Group justify="space-between" wrap="nowrap" align="flex-start">
              <div>
                <Text fw={600}>{s.customer.name} · {s.customer.number} · {s.customer.phone}</Text>
                <Text size="sm" c="dimmed">{s.customer.address} · {s.customer.area}</Text>
                <Text size="sm">{waterText(s.waterBalance)} · {s.bottles} bottles{s.offDay ? ` · off-day ${s.offDay.ref}: ${s.offDay.qty} × 19L, ${pkr(s.offDay.amount)}` : ''}</Text>
                {s.notDeliveredReason && <Text size="sm" c="orange">{s.notDeliveredReason}</Text>}
              </div>
              <Stack gap={4} align="flex-end">
                {s.status === 'delivered' ? <StatusBadge color="green">Delivered {timeLabel(s.deliveredAt)}</StatusBadge> : s.status === 'pending' ? <StatusBadge color="red">Pending</StatusBadge> : <StatusBadge color="orange">Not delivered</StatusBadge>}
                <StatusBadge color={s.kind === 'offday' ? 'grape' : 'blue'}>{s.kind === 'offday' ? 'Off-day delivery' : 'Planned delivery'}</StatusBadge>
              </Stack>
            </Group>
          </Card>
        ))}
        {!stops.length && <Empty>No deliveries for this day with these filters.</Empty>}
      </Stack>
    </Page>
  );
}
