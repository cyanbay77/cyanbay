import { useState } from 'react';
import { Button, Group, SegmentedControl, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { pkr, timeLabel, todayPk, waterText } from '../format';
import { Empty, Page, Stat, StatusBadge } from '../components/ui';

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
    <Page title="Today's activity" actions={<Group justify="flex-end"><TextInput type="date" aria-label="Day" value={date} onChange={(e) => setDate(e.currentTarget.value)} /><Button component={Link} to={`/map?date=${date}`} variant="outline">Show on map</Button></Group>}>
      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing={10}>
        <Stat look="top" label="Stops" value={all.length} />
        <Stat look="top" label="Pending" color="red" value={all.filter((s: any) => s.status === 'pending').length} />
        <Stat look="top" label="Delivered" color="green" value={all.filter((s: any) => s.status === 'delivered').length} />
        <Stat look="top" label="Not delivered" color="orange" value={all.filter((s: any) => s.status === 'not-delivered').length} />
      </SimpleGrid>
      <Group wrap="wrap" gap={16}>
        <SegmentedControl value={status} onChange={setStatus} data={[{ value: 'all', label: 'All' }, { value: 'pending', label: 'Pending' }, { value: 'delivered', label: 'Delivered' }, { value: 'not-delivered', label: 'Not delivered' }]} />
        <SegmentedControl value={kind} onChange={setKind} data={[{ value: 'all', label: 'All types' }, { value: 'planned', label: 'Planned' }, { value: 'offday', label: 'Off-day' }]} />
        <TextInput w={230} placeholder="Search name, number, mobile" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
      </Group>
      <Stack gap={10}>
        {stops.map((s: any) => (
          <article key={s.customer.id + s.kind} className="cb-stop" data-status={s.status}>
            <Group justify="space-between" wrap="wrap" align="center" gap={12}>
              <Stack gap={3} style={{ flex: '1 1 260px', minWidth: 0 }}>
                <Group gap={6}><span className="cb-stop-name">{s.customer.name}</span><Text span size="xs" c="dimmed">{s.customer.number} · {s.customer.phone}</Text></Group>
                <Text size="xs" c="dimmed">{s.customer.address} · {s.customer.area}</Text>
                <Text size="xs" c="gray.8">{waterText(s.waterBalance)} · {s.bottles} bottles{s.offDay ? ` · off-day ${s.offDay.ref}: ${s.offDay.qty} × 19L, ${pkr(s.offDay.amount)}` : ''}</Text>
                {s.notDeliveredReason && <Text size="xs" c="orange.8">{s.notDeliveredReason}</Text>}
              </Stack>
              <Stack gap={6} align="flex-end">
                {s.status === 'delivered' ? <StatusBadge solid color="green">Delivered {timeLabel(s.deliveredAt)}</StatusBadge> : s.status === 'pending' ? <StatusBadge solid color="red">Pending</StatusBadge> : <StatusBadge solid color="orange">Not delivered</StatusBadge>}
                <StatusBadge color={s.kind === 'offday' ? 'grape' : 'teal'}>{s.kind === 'offday' ? 'Off-day delivery' : 'Planned delivery'}</StatusBadge>
              </Stack>
            </Group>
          </article>
        ))}
        {!stops.length && <Empty>No deliveries for this day with these filters.</Empty>}
      </Stack>
    </Page>
  );
}
