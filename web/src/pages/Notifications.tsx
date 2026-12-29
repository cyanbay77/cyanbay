import { Button, Group, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { dateLabel, dayLabel, pkr, timeLabel } from '../format';
import { Card, CustomerLink, Empty, Page, StatusBadge, fail } from '../components/ui';

const STATE: Record<string, [string, string]> = { today: ['Today', 'grape'], upcoming: ['Upcoming', 'grape'], past: ['Past', 'gray'], delivered: ['Delivered', 'green'], cancelled: ['Cancelled', 'red'] };

/** Off-day deliveries customers booked in the app, newest first. Read and unread are kept per person. */
export default function Notifications() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => api('/notifications'), refetchInterval: 60_000 });
  const read = async (ids?: string[]) => { try { await post('/notifications/read', { ids }); qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); } catch (e) { fail(e); } };
  return (
    <Page title="Notifications" actions={data?.unread > 0 && <Button variant="outline" onClick={() => read()}>Mark all as read ({data.unread})</Button>}>
      <Text size="xs" c="dimmed">Off-day deliveries booked by customers. The latest 60 are shown.</Text>
      {data && !data.rows.length && <Empty>No off-day bookings yet.</Empty>}
      {data?.rows.length > 0 && <Card flush><div className="cb-list">{data.rows.map((b: any) => {
        const [label, color] = STATE[b.state];
        return <Group key={b.id} data-unread={b.unread || undefined} justify="space-between" align="center" wrap="wrap">
          <Group align="flex-start" wrap="nowrap" gap="sm">
            <span aria-label={b.unread ? 'Unread' : 'Read'} role="img" style={{ width: 8, height: 8, marginTop: 7, flex: 'none', borderRadius: 8, background: b.unread ? '#5B3FD1' : 'transparent' }} />
            <div>
              <Group gap="xs"><CustomerLink c={b.customer} /><StatusBadge color={color}>{label}</StatusBadge></Group>
              <Text size="sm" fw={b.unread ? 600 : undefined}>{b.qty} × 19L for {dayLabel(b.forDate)} · {pkr(b.amount)}</Text>
              <Text size="xs" c="dimmed">{[b.customer.address, b.area, b.rider ? 'Rider ' + b.rider : 'No rider', b.customer.phone].filter(Boolean).join(' · ')}</Text>
              <Text size="xs" c="dimmed">{b.ref} · booked {dateLabel(b.bookedAt)} {timeLabel(b.bookedAt)}</Text>
              {b.state === 'cancelled' && <Text size="xs" c="red.7">Cancelled by {b.cancelledBy === 'customer' ? 'the customer' : b.cancelledBy}{b.cancelledAt ? `, ${dateLabel(b.cancelledAt)} ${timeLabel(b.cancelledAt)}` : ''}{b.cancelReason ? ' · ' + b.cancelReason : ''}</Text>}
            </div>
          </Group>
          {b.unread && <Button ml="auto" size="xs" variant="outline" onClick={() => read([b.id])}>Mark read</Button>}
        </Group>;
      })}</div></Card>}
    </Page>
  );
}
