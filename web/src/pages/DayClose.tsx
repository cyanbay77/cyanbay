import { Fragment, useEffect, useState } from 'react';
import { Alert, Anchor, Button, Group, Modal, NumberInput, ScrollArea, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { addDays, dateLabel, num, pkr, roleName, signed, timeLabel, todayPk } from '../format';
import { Actions, Card, Page, R, StatusBadge, Th, confirmAction, fail, ok } from '../components/ui';
import { Adjust, CashLedger } from './Ledgers';
import { BankEntry } from './Bank';

type Fix = { how: 'view' | 'entry' | 'adjust'; key: string; name: string; diff: number };
const REASONS = [{ value: 'not-home', label: 'Customer not at home' }, { value: 'not-needed', label: 'Customer did not need water today' }, { value: 'other', label: 'Other (write the reason)' }];

/** Each role closes its own day; closing locks its entries. Only the owner reopens. Branch reps close in the branch app (src/branch/Close.tsx). */
export default function DayClose() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const owner = me!.role === 'OWNER', accountant = me!.role === 'ACCOUNTANT', today = todayPk(), date = params.get('date') || today;
  const { data: d, error } = useQuery({ queryKey: ['day-close', date], queryFn: () => api('/day-close/overview', { query: { date } }) });
  const [counted, setCounted] = useState<Record<string, number | ''>>({});
  const [fix, setFix] = useState<Fix | null>(null);
  useEffect(() => setCounted({}), [date]);
  const refresh = () => ['day-close', 'accounts', 'dashboard', 'ledger', 'stock', 'riders', 'rider-day', 'month-end'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  if (error) return <Page title="Day close"><Alert color="red">{(error as Error).message}</Alert></Page>;
  if (!d) return null;
  const val = (c: any) => { const v = counted[c.key] ?? ''; return v === '' ? null : v; }, show = (c: any, v: number) => (c.money ? pkr(v) : num(v));
  const missing = d.counts.filter((c: any) => val(c) == null), accounts: any[] = d.accounts ?? [], wrong = (accountant ? d.counts : accounts).filter((c: any) => val(c) != null && val(c) !== c.expected);
  const todo = [...d.checks.filter((c: any) => !c.ok).map((c: any) => c.label.toLowerCase().startsWith('undelivered') ? `give a reason for ${d.undelivered.length} stop${d.undelivered.length > 1 ? 's' : ''} not delivered` : `${c.label} (${c.state.toLowerCase()})`),
    ...(missing.length ? [accountant ? 'enter ' + missing.map((c: any) => c.name).join(' and ') + ' as per the statement' : 'count ' + missing.map((c: any) => c.name).join(', ')] : []), ...wrong.map((c: any) => `${c.name} must match the statement: post or correct the missing entries`)];
  const cash = d.counts.find((c: any) => c.key === 'cash'), diff = cash && val(cash) != null ? val(cash)! - cash.expected : 0;
  const close = () => confirmAction(`Close ${dateLabel(date)}?`, `Your entries for the day are locked. Only the owner can reopen.${diff && !accountant ? ` The cash difference of PKR ${signed(diff)} is posted as an adjustment.` : ''}`, 'Close day', async () => {
    const entered = Object.fromEntries(accounts.filter((c) => val(c) != null).map((c) => [c.key, val(c)]));
    const counts = accountant ? Object.fromEntries(d.counts.map((c: any) => [c.key, val(c)])) : d.counts.length ? { cash: val(cash), stock: Object.fromEntries(d.counts.filter((c: any) => !c.money).map((c: any) => [c.key, val(c)])), ...entered } : Object.keys(entered).length ? entered : undefined;
    try { const r = await post('/day-close', { date, counts }); ok(`Day closed.${r.shortage ? ` Cash difference ${pkr(r.shortage)} ${r.shortage < 0 ? 'short' : 'over'} was posted as an adjustment.` : ''}`); setCounted({}); refresh(); } catch (e) { fail(e); }
  }, false);
  const reopen = (role: string, name: string) => { let why = ''; confirmAction(`Reopen ${name}?`, <Stack><Text size="sm">Entries for {dateLabel(date)} can be changed again. The reason is saved in the audit trail.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reopen', async () => { try { await post('/day-close/reopen', { role, date, reason: why }); ok('Reopened.'); refresh(); } catch (e) { fail(e); } }); };
  const last = (x: any) => (x ? `${dateLabel(x.date)}, closed ${dateLabel(x.at)} ${timeLabel(x.at)}` : 'No day closed yet');
  const when = date === today ? 'Today' : dateLabel(date);
  const input = (c: any, label: string, free?: boolean) => <Table.Td w={190}><NumberInput aria-label={c.name + label} placeholder={free ? 'Optional' : undefined} min={free ? undefined : 0} allowDecimal={false} thousandSeparator="," value={counted[c.key] ?? ''} onChange={(n) => setCounted({ ...counted, [c.key]: n === '' || n === '-' ? '' : Number(n) })} /></Table.Td>;
  const gap = (x: number | null) => <R b={!!x} c={x == null ? 'dimmed' : x ? 'red.7' : 'green'}>{x == null ? '–' : x ? signed(x) : 'OK'}</R>;
  return (
    <Page title="Day close" actions={<Group justify="flex-end" align="flex-end"><TextInput type="date" label="Day" value={date} max={today} onChange={(e) => setParams(e.currentTarget.value && e.currentTarget.value !== today ? { date: e.currentTarget.value } : {}, { replace: true })} />{!accountant && <Button variant="outline" component={Link} to="/audit">Audit trail</Button>}</Group>}>
      <Card><Group justify="space-between" align="flex-start">
        <div><Text className="cb-stat-value">{me!.name}</Text><Text size="sm" c="dimmed">Last day closed: {last(d.last)}</Text>{d.mine?.reopenReason && !d.mine.closed && <Text size="sm" c="orange.8">Reopened by the owner: {d.mine.reopenReason}</Text>}</div>
        <Stack gap={4} align="flex-end"><Text size="sm">{when}</Text>{d.mine?.closed ? <StatusBadge color="green">Closed {timeLabel(d.mine.closedAt)}</StatusBadge> : <StatusBadge color="orange">Open</StatusBadge>}</Stack>
      </Group></Card>

      {d.everyone && <Everyone key={date} e={d.everyone} date={date} owner={owner} reopen={reopen} />}
      {d.everyone === undefined && !accountant && <>
        <Alert color="orange">The server is running an older version, so cash, bottles, JazzCash and bank can't be shown here. Rebuild and restart the API.</Alert>
        <Everyone key={date} e={older(d.others)} date={date} owner={owner} reopen={reopen} />
      </>}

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
        {d.counts.length + accounts.length > 0 && <>
          <Text fz={15} fw={600} mb="xs">{accountant || !d.counts.length ? 'Match the accounts' : 'Count what you hold'}</Text>
          <ScrollArea><Table maw={accounts.length ? 1100 : 760} miw={accounts.length ? 820 : undefined}><Table.Thead><Table.Tr><Th>{accountant || !d.counts.length ? 'Account' : 'Item'}</Th><Th right>{accountant || !d.counts.length ? 'As per the books' : 'Expected'}</Th><Th right>{accountant || !d.counts.length ? 'As per the statement' : 'Counted'}</Th><Th right>Difference</Th>{accounts.length > 0 && <Th />}</Table.Tr></Table.Thead><Table.Tbody>
            {d.counts.map((c: any) => { const v = val(c); return <Table.Tr key={c.key}><Table.Td>{c.name}</Table.Td><R>{show(c, c.expected)}</R>{input(c, accountant ? ' as per the statement' : ' counted')}{gap(v == null ? null : v - c.expected)}{accounts.length > 0 && <Table.Td />}</Table.Tr>; })}
            {accounts.map((c) => { const v = val(c), x = v == null ? null : v - c.expected, open = (how: Fix['how']) => setFix({ how, key: c.key, name: c.name, diff: x ?? 0 }); return <Table.Tr key={c.key}><Table.Td>{c.name}<Text size="xs" c="dimmed">As per the statement</Text></Table.Td><R>{pkr(c.expected)}</R>{input(c, ' as per the statement', true)}{gap(x)}
              <Table.Td w={280}><Group gap={6} justify="flex-end" wrap="nowrap"><Button size="compact-sm" variant="subtle" aria-label={c.name + ' statement'} onClick={() => open('view')}>Statement</Button><Button size="compact-sm" variant="outline" aria-label={'Add ' + c.name + ' entry'} onClick={() => open('entry')}>Add entry</Button><Button size="compact-sm" variant="default" aria-label={'Adjust ' + c.name} onClick={() => open('adjust')}>Adjust</Button></Group></Table.Td></Table.Tr>; })}
          </Table.Tbody></Table></ScrollArea>
          {d.counts.length > 0 && <Text size="xs" c="dimmed" mt="xs">{accountant ? 'JazzCash and bank must match their statements before you can close.' : 'Without what you already sent and is not accepted yet. A cash difference is posted as an adjustment; a bottle difference is recorded for the owner to correct in Stock.'}</Text>}
          {accounts.length > 0 && <Text size="xs" c="dimmed" mt={4}>JazzCash and bank are optional. Leave them empty if the accountant matches them. A balance you enter must match the books before you can close.</Text>}
        </>}
        {!d.counts.length && <Text size="sm" c="dimmed" mt={accounts.length ? 'xs' : 0}>This day is over, so cash and bottles can no longer be counted for it. Closing locks its entries.</Text>}
        {todo.length > 0 && <Alert color="orange" mt="sm">Still to do: {todo.join('; ')}.</Alert>}
        <Actions mt="md"><Button className="cb-big" disabled={todo.length > 0} onClick={close}>Close day and lock my entries</Button></Actions>
      </Card>}
      {fix?.how === 'view' && <StatementModal code={fix.key} name={fix.name} date={date} onClose={() => setFix(null)} />}
      {fix?.how === 'entry' && <Modal opened size="xl" title={'New ' + fix.name + ' entry'} onClose={() => setFix(null)}><BankEntry preset={{ account: fix.key, diff: fix.diff, date }} cancel={<Button variant="default" onClick={() => setFix(null)}>Cancel</Button>} onSaved={() => setFix(null)} /></Modal>}
      {fix?.how === 'adjust' && <Adjust start={fix.key} preset={{ diff: fix.diff, date }} onClose={() => setFix(null)} />}
    </Page>
  );
}

function StatementModal({ code, name, date, onClose }: { code: string; name: string; date: string; onClose: () => void }) {
  const [from, setFrom] = useState(addDays(date, -6));
  const [to, setTo] = useState(date);
  return <Modal opened size={1100} title={name + ' statement'} onClose={onClose}><Stack><CashLedger statement code={code} range={{ from, to, setFrom, setTo }} /></Stack></Modal>;
}

/** What was counted or matched at a close. */
function countLines(c: any): { name: string; money: boolean; expected: number; counted: number }[] {
  if (!c) return [];
  // older accountant closes kept only the balance, which had to match
  const accounts = [['jazz', 'JazzCash'], ['bank', 'Bank']].map(([k, name]) => c.accounts?.[k] ?? (typeof c[k] === 'number' ? { name, expected: c[k], counted: c[k] } : null)).filter(Boolean);
  return [...(c.cashExpected != null ? [{ name: 'Cash', money: true, expected: c.cashExpected, counted: c.cash }] : []), ...accounts.map((a) => ({ ...a, money: true })), ...(Object.values(c.stock ?? {}) as any[]).map((s) => ({ ...s, money: false }))];
}
const meterText = (m: any) => `${num(m.reading)} L${m.reason ? ' · ' + m.reason : ''}`;
const diffText = (n: number) => (n ? `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-US')}` : 'OK');

/** The users an older API sends, without their balances. */
const older = (others: any[]) => ({ old: true, products: [], rows: others.map((r) => ({ name: r.who || 'Nobody yet', label: r.name, cash: null, close: { ...r, first: true } })) });

/** Everyone's cash and items, with the state of their day close. */
function Everyone({ e, date, owner, reopen }: { e: any; date: string; owner: boolean; reopen: (role: string, name: string) => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const tail = owner ? 3 : 2, dash = <Text span size="sm" c="dimmed">–</Text>;
  return (
    <Card flush>
      <div className="cb-card-head">
        <Text fw={600} fz={15}>{e.old ? 'Other users' : `Cash and bottles by holder${e.past ? ` at the end of ${dateLabel(date)}` : ' now'}`}</Text>
        {!e.old && <Text size="xs" c="dimmed">{e.past ? 'Balances from the books. What was in transit on a past day is not shown separately.' : 'Without what has been sent and not accepted yet; that is in the "In transit" row.'} After a close, open its counts to see what was entered.</Text>}
      </div>
      <ScrollArea><Table miw={760 + e.products.length * 80}>
        <Table.Thead><Table.Tr><Th>Holder</Th><Th right>Cash (PKR)</Th>{e.products.map((p: any) => <Th key={p.id} right>{p.name}</Th>)}<Th>Day close</Th><Th>Last closed</Th>{owner && <Th />}</Table.Tr></Table.Thead>
        <Table.Tbody>
          {e.rows.map((h: any, i: number) => {
            const c = h.close, own = !!c?.first && !h.withAdmin, lines = own ? countLines(c.counts) : [], meter = own ? c.counts?.meter : null;
            const more = lines.length > 0 || !!meter, shown = more && open.has(c.role), off = lines.filter((l) => l.counted !== l.expected).length + (meter?.reason ? 1 : 0);
            return <Fragment key={h.userId ?? h.code ?? i}>
              <Table.Tr>
                <Table.Td>{h.code ? <Anchor component={Link} to={'/ledgers?code=' + encodeURIComponent(h.code)} size="sm">{h.name}</Anchor> : <Text span size="sm" fw={h.userId ? 600 : 400}>{h.name}</Text>}
                  {h.label && <Text size="xs" c="dimmed">{h.label}</Text>}{h.role && <Text size="xs" c="dimmed">{roleName[h.role]}{h.role === 'BRANCH_REP' && h.branch ? ' · ' + h.branch : ''}</Text>}
                  {h.transit > 0 && <Text size="xs" c="orange.8">{pkr(h.transit)} sent, in transit</Text>}</Table.Td>
                <R b={h.cash != null} c={h.cash == null ? 'dimmed' : h.cash < 0 ? 'red.7' : undefined}>{h.cash == null ? '–' : signed(h.cash)}</R>
                {e.products.map((p: any, k: number) => <R key={p.id} c={h.stock ? undefined : 'dimmed'}>{h.stock ? num(h.stock[p.id]) : k === 0 && h.stockNote ? <Text span size="xs">{h.stockNote}</Text> : '–'}</R>)}
                <Table.Td style={{ whiteSpace: 'nowrap' }}>{!c ? dash : <>
                  <StatusBadge color={c.closed ? 'green' : c.reopenedAt ? 'orange' : 'gray'}>{c.closed ? 'Closed ' + timeLabel(c.closedAt) : c.reopenedAt ? 'Reopened' : 'Open'}</StatusBadge>
                  {h.withAdmin && <Text size="xs" c="dimmed" mt={2}>Part of admin close</Text>}
                  {own && c.reopenedAt && !c.closed && <Text size="xs" c="orange.8" mt={2} maw={220} style={{ whiteSpace: 'normal' }}>{c.reopenReason}</Text>}
                  {more && <div><Anchor component="button" type="button" size="xs" c={off ? 'orange.8' : undefined} aria-expanded={shown} onClick={() => toggle(c.role)}>{shown ? 'Hide counts' : off ? `${off} difference${off > 1 ? 's' : ''}` : 'View counts'}</Anchor></div>}
                </>}</Table.Td>
                <Table.Td style={{ whiteSpace: 'nowrap' }}>{!c ? dash : c.last ? <>{dateLabel(c.last.date)}<Text size="xs" c="dimmed">closed {dateLabel(c.last.at) === dateLabel(c.last.date) ? '' : dateLabel(c.last.at) + ' '}at {timeLabel(c.last.at)}</Text></> : <Text span size="xs" c="dimmed">No day closed yet</Text>}</Table.Td>
                {owner && <Table.Td ta="right">{own && c.closed && !c.mine && <Button size="compact-sm" variant="light" color="red" onClick={() => reopen(c.role, h.userId || (h.label && h.name !== 'Nobody yet') ? h.name : c.name)}>Reopen</Button>}</Table.Td>}
              </Table.Tr>
              {shown && <Table.Tr className="cb-opening"><Table.Td colSpan={2 + e.products.length + tail}>
                <Table maw={640} bg="white"><Table.Thead><Table.Tr><Th>Counted at close</Th><Th right>Expected</Th><Th right>Counted</Th><Th right>Difference</Th></Table.Tr></Table.Thead><Table.Tbody>
                  {lines.map((l) => { const show = (v: number) => (l.money ? pkr(v) : num(v)), x = l.counted - l.expected; return <Table.Tr key={l.name}><Table.Td>{l.name}</Table.Td><R>{show(l.expected)}</R><R>{show(l.counted)}</R><R b={!!x} c={x ? 'orange.8' : 'dimmed'}>{diffText(x)}</R></Table.Tr>; })}
                  {meter && <Table.Tr><Table.Td>Meter</Table.Td><Table.Td colSpan={2} ta="right">{meterText(meter)}</Table.Td><R c={meter.reason ? 'orange.8' : 'dimmed'}>{diffText(meter.diff)}</R></Table.Tr>}
                </Table.Tbody></Table>
              </Table.Td></Table.Tr>}
            </Fragment>;
          })}
          {!e.past && !e.old && <Table.Tr c="dimmed" className="cb-opening"><Table.Td>In transit (handovers not yet accepted)</Table.Td><R>{num(e.inTransit.cash)}</R>{e.products.map((p: any) => <R key={p.id}>{num(e.inTransit.stock[p.id])}</R>)}<Table.Td colSpan={tail} /></Table.Tr>}
          {e.total && <Table.Tr className="cb-total"><Table.Td>Total</Table.Td><R b>{signed(e.total.cash)}</R>{e.products.map((p: any) => <R key={p.id} b>{num(e.total.stock[p.id])}</R>)}<Table.Td colSpan={tail} /></Table.Tr>}
        </Table.Tbody>
      </Table></ScrollArea>
    </Card>
  );
}

/** What was counted at a close: only what differs is coloured. */
function CountNotes({ c }: { c: any }) {
  return <>
    {countLines(c).map((l) => { const x = l.counted - l.expected; return <Text key={l.name} size="xs" c={x ? 'orange' : 'dimmed'}>{l.name}: {l.money ? pkr(l.counted) : `${l.counted} of ${l.expected}`} · difference {diffText(x)}</Text>; })}
    {c.meter && <Text size="xs" c={c.meter.diff && c.meter.reason ? 'orange' : 'dimmed'}>Meter: {meterText(c.meter)} · difference {diffText(c.meter.diff)}</Text>}
  </>;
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
