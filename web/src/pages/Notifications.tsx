import { Button, Group, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { dateLabel, dayLabel, pkr, timeLabel } from '../format';
import { Card, CustomerLink, Empty, Page, StatusBadge, fail } from '../components/ui';

const STATE: Record<string, [string, string]> = { today: ['Today', 'orange'], upcoming: ['Upcoming', 'teal'], past: ['Past', 'gray'], delivered: ['Delivered', 'green'], cancelled: ['Cancelled', 'red'] };

/** Off-day deliveries customers booked in the app, newest first. Read and unread are kept per person. */
export default function Notifications() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => api('/notifications'), refetchInterval: 60_000 });
  const read = async (ids?: string[]) => { try { await post('/notifications/read', { ids }); qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); } catch (e) { fail(e); } };
  return (
    <Page title="Notifications" actions={data?.unread > 0 && <Button variant="default" onClick={() => read()}>Mark all as read ({data.unread})</Button>}>
      <Text size="sm" c="dimmed">Off-day deliveries booked by customers. The latest 60 are shown.</Text>
      {data && !data.rows.length && <Empty>No off-day bookings yet.</Empty>}
      <Stack gap="xs">{(data?.rows ?? []).map((b: any) => {
        const [label, color] = STATE[b.state];
        return <Card key={b.id} p="sm"><Group justify="space-between" align="flex-start" wrap="nowrap">
          <Group align="flex-start" wrap="nowrap" gap="sm">
            <span aria-label={b.unread ? 'Unread' : 'Read'} role="img" style={{ width: 9, height: 9, marginTop: 7, flex: 'none', borderRadius: 9, background: b.unread ? 'var(--mantine-color-red-6)' : 'transparent' }} />
            <div>
              <Group gap="xs"><CustomerLink c={b.customer} /><StatusBadge color={color}>{label}</StatusBadge></Group>
              <Text size="sm" fw={b.unread ? 600 : undefined}>{b.qty} × 19L for {dayLabel(b.forDate)} · {pkr(b.amount)}</Text>
              <Text size="xs" c="dimmed">{[b.customer.address, b.area, b.rider ? 'Rider ' + b.rider : 'No rider', b.customer.phone].filter(Boolean).join(' · ')}</Text>
              <Text size="xs" c="dimmed">{b.ref} · booked {dateLabel(b.bookedAt)} {timeLabel(b.bookedAt)}</Text>
              {b.state === 'cancelled' && <Text size="xs" c="red.7">Cancelled by {b.cancelledBy === 'customer' ? 'the customer' : b.cancelledBy}{b.cancelledAt ? `, ${dateLabel(b.cancelledAt)} ${timeLabel(b.cancelledAt)}` : ''}{b.cancelReason ? ' · ' + b.cancelReason : ''}</Text>}
            </div>
          </Group>
          {b.unread && <Button size="xs" variant="light" onClick={() => read([b.id])}>Mark read</Button>}
        </Group></Card>;
      })}</Stack>
    </Page>
  );
}
