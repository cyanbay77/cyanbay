import { useEffect, useState } from 'react';
import { Alert, Button, Group, NumberInput, Select, SimpleGrid, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { dateLabel, num, pkr, signed, timeLabel, todayPk } from '../format';
import { Actions, Card, Page, R, StatusBadge, Th, confirmAction, fail, ok } from '../components/ui';

const REASONS = [{ value: 'not-home', label: 'Customer not at home' }, { value: 'not-needed', label: 'Customer did not need water today' }, { value: 'other', label: 'Other (write the reason)' }];

/** Each role closes its own day; closing locks its entries. Only the owner reopens. Branch reps close in the branch app (src/branch/Close.tsx). */
export default function DayClose() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const owner = me!.role === 'OWNER', accountant = me!.role === 'ACCOUNTANT', today = todayPk(), date = params.get('date') || today;
  const { data: d, error } = useQuery({ queryKey: ['day-close', date], queryFn: () => api('/day-close/overview', { query: { date } }) });
  const [counted, setCounted] = useState<Record<string, number | ''>>({});
  useEffect(() => setCounted({}), [date]);
  const refresh = () => ['day-close', 'accounts', 'dashboard', 'ledger', 'stock', 'riders', 'rider-day', 'month-end'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  if (error) return <Page title="Day close"><Alert color="red">{(error as Error).message}</Alert></Page>;
  if (!d) return null;
  const val = (c: any) => { const v = counted[c.key] ?? ''; return v === '' ? null : v; }, show = (c: any, v: number) => (c.money ? pkr(v) : num(v));
  const missing = d.counts.filter((c: any) => val(c) == null), wrong = accountant ? d.counts.filter((c: any) => val(c) != null && val(c) !== c.expected) : [];
  const todo = [...d.checks.filter((c: any) => !c.ok).map((c: any) => c.label.toLowerCase().startsWith('undelivered') ? `give a reason for ${d.undelivered.length} stop${d.undelivered.length > 1 ? 's' : ''} not delivered` : `${c.label} (${c.state.toLowerCase()})`),
    ...(missing.length ? [accountant ? 'enter ' + missing.map((c: any) => c.name).join(' and ') + ' as per the statement' : 'count ' + missing.map((c: any) => c.name).join(', ')] : []), ...wrong.map((c: any) => `${c.name} must match the statement: post or correct the missing entries`)];
  const cash = d.counts.find((c: any) => c.key === 'cash'), diff = cash && val(cash) != null ? val(cash)! - cash.expected : 0;
  const close = () => confirmAction(`Close ${dateLabel(date)}?`, `Your entries for the day are locked. Only the owner can reopen.${diff && !accountant ? ` The cash difference of PKR ${signed(diff)} is posted as an adjustment.` : ''}`, 'Close day', async () => {
    const counts = accountant ? Object.fromEntries(d.counts.map((c: any) => [c.key, val(c)])) : d.counts.length ? { cash: val(cash), stock: Object.fromEntries(d.counts.filter((c: any) => !c.money).map((c: any) => [c.key, val(c)])) } : undefined;
    try { const r = await post('/day-close', { date, counts }); ok(`Day closed.${r.shortage ? ` Cash difference ${pkr(r.shortage)} ${r.shortage < 0 ? 'short' : 'over'} was posted as an adjustment.` : ''}`); setCounted({}); refresh(); } catch (e) { fail(e); }
  }, false);
  const reopen = (role: string, name: string) => { let why = ''; confirmAction(`Reopen ${name}?`, <Stack><Text size="sm">Entries for {dateLabel(date)} can be changed again. The reason is saved in the audit trail.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reopen', async () => { try { await post('/day-close/reopen', { role, date, reason: why }); ok('Reopened.'); refresh(); } catch (e) { fail(e); } }); };
  const last = (x: any) => (x ? `${dateLabel(x.date)}, closed ${dateLabel(x.at)} ${timeLabel(x.at)}` : 'No day closed yet');
  const when = date === today ? 'Today' : dateLabel(date);
  return (
    <Page title="Day close" actions={<Group justify="flex-end" align="flex-end"><TextInput type="date" label="Day" value={date} max={today} onChange={(e) => setParams(e.currentTarget.value && e.currentTarget.value !== today ? { date: e.currentTarget.value } : {}, { replace: true })} />{!accountant && <Button variant="outline" component={Link} to="/audit">Audit trail</Button>}</Group>}>
      <Card><Group justify="space-between" align="flex-start">
        <div><Text className="cb-stat-value">{me!.name}</Text><Text size="sm" c="dimmed">Last day closed: {last(d.last)}</Text>{d.mine?.reopenReason && !d.mine.closed && <Text size="sm" c="orange.8">Reopened by the owner: {d.mine.reopenReason}</Text>}</div>
        <Stack gap={4} align="flex-end"><Text size="sm">{when}</Text>{d.mine?.closed ? <StatusBadge color="green">Closed {timeLabel(d.mine.closedAt)}</StatusBadge> : <StatusBadge color="orange">Open</StatusBadge>}</Stack>
      </Group></Card>

      {d.others.length > 0 && <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>{d.others.map((r: any) => <Card key={r.role} p="sm">
        <Group justify="space-between" align="flex-start" wrap="nowrap"><div><Text fw={600} size="xs" c="gray.8">{r.name.replace(/ rep .*?(\(|$)/, ' rep $1')}</Text><Text size="sm" fw={600}>{r.who || 'Nobody yet'}</Text></div>
          {r.closed ? <StatusBadge color="green">Closed {timeLabel(r.closedAt)}</StatusBadge> : r.reopenedAt ? <StatusBadge color="orange">Reopened</StatusBadge> : <StatusBadge color="gray">Open</StatusBadge>}</Group>
        <Text size="xs" c="dimmed">Last day closed: {last(r.last)}</Text>
        {r.reopenedAt && !r.closed && <Text size="xs" c="orange.8">{r.reopenReason}</Text>}
        {r.counts && <CountNotes c={r.counts} />}
        {owner && r.closed && <Actions mt="xs"><Button size="compact-sm" variant="light" color="red" onClick={() => reopen(r.role, r.who || r.name)}>Reopen</Button></Actions>}
      </Card>)}</SimpleGrid>}

      {!d.mine?.closed && d.undelivered.length > 0 && <Card>
        <Text fz={15} fw={600}>Not delivered {date === today ? 'today' : 'that day'} · {d.undelivered.length}</Text>
        <Text size="xs" c="dimmed" mb="sm">Choose why for each. Customers who were not at home or did not need water get a message when you close the day.</Text>
        <div className="cb-list">{d.undelivered.map((s: any) => <Undelivered key={s.customer.id} s={s} date={date} done={refresh} />)}</div>
      </Card>}
      {d.explained.length > 0 && <Card><Text fz={15} fw={600} mb="xs">Explained {date === today ? 'today' : 'that day'} · {d.explained.length}</Text><div className="cb-list">{d.explained.map((s: any) => <Text key={s.customer.id} size="sm">{s.customer.name} · {s.customer.number}: <b>{s.reason}</b></Text>)}</div></Card>}

      {d.checks.length > 0 && <Card><Text fz={15} fw={600} mb="xs">Checklist</Text><Table><Table.Tbody>{d.checks.map((c: any) => <Table.Tr key={c.key}><Table.Td pl={0} fz={14}>{c.label}</Table.Td><Table.Td ta="right" pr={0}><StatusBadge color={c.ok ? 'green' : 'red'}><span aria-label={c.ok ? 'Done' : 'To do'}>{c.ok ? '✓' : '✕'}</span> {c.state}</StatusBadge></Table.Td></Table.Tr>)}</Table.Tbody></Table></Card>}

      {d.mine?.closed ? <Alert color="green">
        <Text fz={15} fw={600}>{when === 'Today' ? 'Today is closed' : `${when} is closed`}</Text><Text size="sm">Your entries for this day are locked.{owner ? '' : ' Ask the owner if something has to be changed.'}</Text>{d.mine.counts && <CountNotes c={d.mine.counts} />}
        {owner && <Actions mt="sm"><Button variant="default" onClick={() => reopen('owner', 'my day')}>Reopen my day</Button></Actions>}
      </Alert> : <Card>
        {d.counts.length > 0 ? <>
          <Text fz={15} fw={600} mb="xs">{accountant ? 'Match the accounts' : 'Count what you hold'}</Text>
          <Table maw={760}><Table.Thead><Table.Tr><Th>{accountant ? 'Account' : 'Item'}</Th><Th right>{accountant ? 'As per the books' : 'Expected'}</Th><Th right>{accountant ? 'As per the statement' : 'Counted'}</Th><Th right>Difference</Th></Table.Tr></Table.Thead><Table.Tbody>
            {d.counts.map((c: any) => { const v = val(c), x = v == null ? null : v - c.expected; return <Table.Tr key={c.key}><Table.Td>{c.name}</Table.Td><R>{show(c, c.expected)}</R><Table.Td w={190}><NumberInput aria-label={c.name + (accountant ? ' as per the statement' : ' counted')} min={0} allowDecimal={false} thousandSeparator="," value={counted[c.key] ?? ''} onChange={(n) => setCounted({ ...counted, [c.key]: n === '' ? '' : Number(n) })} /></Table.Td><R b={!!x} c={x == null ? 'dimmed' : x ? 'red.7' : 'green'}>{x == null ? '–' : x ? signed(x) : 'OK'}</R></Table.Tr>; })}
          </Table.Tbody></Table>
          <Text size="xs" c="dimmed" mt="xs">{accountant ? 'JazzCash and bank must match their statements before you can close.' : 'Without what you already sent and is not accepted yet. A cash difference is posted as an adjustment; a bottle difference is recorded for the owner to correct in Stock.'}</Text>
        </> : <Text size="sm" c="dimmed">This day is over, so cash and bottles can no longer be counted for it. Closing locks its entries.</Text>}
        {todo.length > 0 && <Alert color="orange" mt="sm">Still to do: {todo.join('; ')}.</Alert>}
        <Actions mt="md"><Button className="cb-big" disabled={todo.length > 0} onClick={close}>Close day and lock my entries</Button></Actions>
      </Card>}
    </Page>
  );
}

/** What a branch rep counted when he closed: only what differs is coloured. */
function CountNotes({ c }: { c: any }) {
  const diff = (n: number) => (n ? `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-US')}` : 'OK');
  const lines: [string, number, string][] = [];
  if (c.cashExpected != null) lines.push(['Cash', c.cash - c.cashExpected, pkr(c.cash)]);
  for (const s of Object.values(c.stock ?? {}) as any[]) lines.push([s.name, s.counted - s.expected, `${s.counted} of ${s.expected}`]);
  if (c.meter) lines.push(['Meter', c.meter.diff, `${c.meter.reading.toLocaleString('en-US')} L${c.meter.reason ? ' · ' + c.meter.reason : ''}`]);
  const accepted = (k: string) => k === 'Meter' && !c.meter.reason;
  return <>{lines.map(([k, d, t]) => <Text key={k} size="xs" c={d && !accepted(k) ? 'orange' : 'dimmed'}>{k}: {t} · difference {diff(d)}</Text>)}</>;
}

function Undelivered({ s, date, done }: { s: any; date: string; done: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [text, setText] = useState('');
  return (
    <Group align="flex-end" wrap="wrap">
      <div style={{ flex: '1 1 240px' }}><Text fw={600} size="sm">{s.customer.name} · {s.customer.number}</Text><Group gap={6} mt={3}><StatusBadge color={s.kind === 'offday' ? 'grape' : 'blue'}>{s.kind === 'offday' ? 'Off-day booking' : 'Planned delivery'}</StatusBadge><Text size="xs" c="dimmed">{s.customer.area}</Text></Group></div>
      <Select placeholder="Reason not delivered" aria-label={'Reason for ' + s.customer.name} w={270} data={REASONS} value={code} onChange={setCode} />
      {code === 'other' && <TextInput placeholder="Write the reason" aria-label="Write the reason" value={text} onChange={(e) => setText(e.currentTarget.value)} />}
      <Button ml="auto" color="green" disabled={!code || (code === 'other' && text.trim().length < 3)} onClick={async () => { try { await post('/visits', { customerId: s.customer.id, code, reason: code === 'other' ? text : undefined, offDayBookingId: s.offDay?.id, date }); ok('Saved.'); done(); } catch (e) { fail(e); } }}>Save</Button>
    </Group>
  );
}
