import { useState } from 'react';
import { Button, Group, NumberInput, SegmentedControl, Select, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { addDays, dateLabel, pkr, roleName, timeLabel, todayPk } from '../format';
import { Actions, Card, Csv, DataTable, FromTo, Page, StatusBadge, confirmAction, fail, ok } from '../components/ui';

const ST: Record<string, [string, string]> = { OPEN: ['Waiting', 'orange'], ACCEPTED: ['Accepted', 'green'], REJECTED: ['Rejected', 'red'], CANCELLED: ['Cancelled', 'gray'] };
const GAP = '\u00a0'; // keeps the fields of the form on one line
const VIEWS: Record<string, (h: any) => boolean> = { all: () => true, tome: (h) => h.canAccept, byme: (h) => h.mine, transit: (h) => h.status === 'OPEN' };

/** Cash and stock on its way from one person to another. The accountant sees and confirms the deposits into JazzCash and the bank. */
export default function Handovers() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const office = me!.role !== 'ACCOUNTANT';
  const [from, setFrom] = useState(addDays(todayPk(), -29));
  const [to, setTo] = useState(todayPk());
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  const [kind, setKind] = useState('all');
  const { data = [] } = useQuery({ queryKey: ['handovers', from, to], queryFn: () => api<any[]>('/handovers', { query: { from, to } }), enabled: from <= to });
  const refresh = () => ['handovers', 'parties', 'dashboard', 'stock', 'accounts', 'ledger', 'riders', 'rider-day'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const text = q.trim().toLowerCase(), ofKind = data.filter((h) => kind === 'all' || h.kind === kind);
  const rows = ofKind.filter((h) => VIEWS[view](h) && (!text || [h.ref, h.from, h.to, h.what, h.amount, h.tid, h.note, h.reason, ST[h.status][0]].some((v) => String(v ?? '').toLowerCase().includes(text))));
  const act = (h: any, path: string, msg: string, body?: object) => async () => { try { await post(`/handovers/${h.id}/${path}`, body); ok(msg); refresh(); } catch (e) { fail(e); } };
  const tab = (value: string, label: string) => ({ value, label: `${label} (${ofKind.filter(VIEWS[value]).length})` });
  return (
    <Page title={office ? 'Handovers' : 'Branch deposits'} actions={<Csv name={`handovers-${from}-to-${to}`} rows={() => rows.map((h) => ({ Sent: h.createdAt, ID: h.ref, Kind: h.kind === 'STOCK' ? 'Inventory' : 'Cash', From: h.from, To: h.to, What: h.what, 'Amount PKR': h.kind === 'CASH' ? h.amount : '', 'Transaction ID': h.tid ?? '', Note: h.note ?? '', Status: ST[h.status][0], Reason: h.reason ?? '' }))} />}>
      {office && <NewHandover done={refresh} />}
      <Card p="sm"><Group align="flex-end" wrap="wrap">
        <FromTo {...{ from, to, setFrom, setTo }} />
        <TextInput label="Search" placeholder="ID, name, amount, note" w={230} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        {office && <Select label="Kind" w={150} allowDeselect={false} value={kind} onChange={(v) => setKind(v!)} data={[{ value: 'all', label: 'All kinds' }, { value: 'CASH', label: 'Cash' }, { value: 'STOCK', label: 'Inventory' }]} />}
        <SegmentedControl value={view} onChange={setView} data={[tab('all', 'All'), tab('tome', 'To accept'), ...(office ? [tab('byme', 'Sent by me')] : []), tab('transit', 'In transit')]} />
      </Group><Text size="xs" c="dimmed" mt="xs">Handovers still waiting are always shown, whatever the dates.</Text></Card>
      <DataTable search={false} data={rows} empty="No handovers match." columns={[
        { header: 'Sent', accessorKey: 'createdAt', cell: (c) => <>{dateLabel(c.getValue())}<Text size="xs" c="dimmed">{timeLabel(c.getValue())}</Text></> },
        { header: 'ID', accessorKey: 'ref', cell: (c) => <Text size="xs" fw={700} c="teal" style={{ whiteSpace: 'nowrap' }}>{c.getValue()}</Text> }, { header: 'Kind', accessorKey: 'kind', cell: (c) => <StatusBadge color={c.getValue() === 'STOCK' ? 'blue' : 'teal'}>{c.getValue() === 'STOCK' ? 'Inventory' : 'Cash'}</StatusBadge> },
        { header: 'From', accessorKey: 'from' }, { header: 'To', accessorKey: 'to' },
        { header: 'What', accessorKey: 'what', cell: (c) => { const h = c.row.original; return <><Text size="sm" fw={600}>{h.what}</Text>{(h.tid || h.note) && <Text size="xs" c="dimmed">{[h.tid && 'ID ' + h.tid, h.note].filter(Boolean).join(' · ')}</Text>}</>; } },
        { header: 'Status', accessorKey: 'status', cell: (c) => { const h = c.row.original; const s = ST[h.status]; return <Stack gap={2} align="flex-start"><StatusBadge color={h.overdue ? 'red' : s[1]}>{h.overdue ? 'Overdue' : s[0]}{h.status === 'OPEN' ? ` · ${h.ageHours} h` : ''}</StatusBadge>{h.reason && <Text size="xs">{h.reason}</Text>}</Stack>; } },
        { header: '', id: 'actions', cell: (c) => { const h = c.row.original; return <Group gap="xs" wrap="nowrap" justify="flex-end">
          {h.canAccept && <Button size="xs" onClick={() => confirmAction(`Accept ${h.what}?`, h.toAccount ? `Accept it only when ${pkr(h.amount)} shows in the ${h.to} (ID ${h.tid}).` : `From ${h.from}, to ${h.to}. Count it first.`, 'Accept', act(h, 'accept', h.ref + ' accepted.'), false)}>Accept</Button>}
          {h.canAccept && <Button size="xs" color="red" variant="light" onClick={() => { let why = ''; confirmAction('Reject ' + h.ref + '?', <Stack><Text size="sm">It stays with {h.from}.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reject', () => act(h, 'reject', 'Rejected.', { reason: why })()); }}>Reject</Button>}
          {h.canCancel && <Button size="xs" color="red" variant="light" onClick={() => confirmAction('Cancel this handover?', `${h.ref}. It stays with you.`, 'Cancel handover', act(h, 'cancel', 'Cancelled.'))}>Cancel</Button>}
        </Group>; } },
      ]} />
    </Page>
  );
}

/** Send cash or bottles, or take a rider's cash. `only` keeps it to one kind. */
export function NewHandover({ done, only }: { done: () => void; only?: 'STOCK' }) {
  const { me } = useAuth();
  const { data: p } = useQuery({ queryKey: ['parties'], queryFn: () => api('/handovers/parties') });
  const stock = useQuery({ queryKey: ['stock'], queryFn: () => api('/stock') });
  const [kind, setKind] = useState<string>(only ?? 'CASH');
  const [from, setFrom] = useState('me');
  const [to, setTo] = useState<string | null>(null);
  const [amount, setAmount] = useState(0);
  const [tid, setTid] = useState('');
  const [note, setNote] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  if (!p) return null;
  const cash = kind === 'CASH', mine = stock.data?.places.find((x: any) => x.mine);
  const rider = cash && from !== 'me' ? p.riders?.find((r: any) => r.id === from) : null, free = rider ? rider.free : p.free ?? 0;
  const people = p.cash.map((u: any) => ({ value: u.id, label: `${u.name} (${roleName[u.role]}${u.branch ? ', ' + u.branch : ''})`, name: u.name })), accounts = p.accounts.map((a: any) => ({ value: a.id, label: a.name, name: a.name }));
  const receiver = rider ? { value: me!.id, name: 'you' } : cash ? [...people, ...accounts].find((x: any) => x.value === to) : p.stock.filter((x: any) => x.holder === to).map((x: any) => ({ value: x.holder, name: x.person ?? x.name }))[0];
  const deposit = cash && !rider && ['jazz', 'bank'].includes(to ?? ''), items = (mine?.items ?? []).filter((i: any) => qty[i.productId]);
  const what = cash ? pkr(amount) : items.map((i: any) => `${qty[i.productId]} × ${i.name}`).join(', ');
  const ready = receiver && (cash ? amount > 0 && amount <= free && (!deposit || tid.trim().length >= 3) : items.length > 0 && items.every((i: any) => qty[i.productId] <= i.free));
  const pick = (k: string) => { setKind(k); setTo(null); setFrom('me'); };
  const send = async () => {
    try {
      const extra = { note: note || undefined };
      if (rider) await post('/handovers/collect', { riderId: rider.id, amount, ...extra });
      else await post('/handovers', cash ? { amount, ...(deposit ? { toAccount: to, tid } : { toUserId: to }), ...extra } : { kind: 'STOCK', toHolder: to, items: items.map((i: any) => ({ productId: i.productId, qty: qty[i.productId] })), ...extra });
      ok(rider ? `${pkr(amount)} collected from ${rider.name}.` : 'Sent. Waiting for acceptance.'); setAmount(0); setQty({}); setTid(''); setNote(''); done();
    } catch (e) { fail(e); }
  };
  return (
    <Card>
      <Group justify="space-between" mb="sm"><Text fw={600} fz={15}>{only ? `Hand over stock from ${mine?.name ?? 'your stock'}` : 'New handover'}</Text>{!only && <SegmentedControl size="xs" value={kind} onChange={pick} data={[{ value: 'CASH', label: 'Cash' }, { value: 'STOCK', label: 'Inventory' }]} />}</Group>
      <Group align="flex-start" wrap="wrap">
        {!only && <Select label="From" w={230} allowDeselect={false} value={from} onChange={(v) => { setFrom(v!); setTo(null); }} description={cash ? `${pkr(free)} free` : GAP}
          data={[{ group: 'Me', items: [{ value: 'me', label: cash ? me!.name : mine?.name ?? me!.name }] }, ...(cash && p.riders?.length ? [{ group: 'Riders (collect their cash)', items: p.riders.map((r: any) => ({ value: r.id, label: r.name })) }] : [])]} />}
        {rider ? <TextInput label="To" description={GAP} value={me!.name} readOnly w={230} />
          : <Select label="To" description={GAP} placeholder="Pick" w={260} searchable value={to} onChange={setTo} data={cash ? [{ group: 'People', items: people }, ...(accounts.length ? [{ group: 'Accounts', items: accounts }] : [])] : p.stock.map((x: any) => ({ value: x.holder, label: x.person ? `${x.name} (${x.person})` : x.name }))} />}
        {cash ? <NumberInput label="Amount (PKR)" description={GAP} w={150} value={amount} min={0} allowDecimal={false} thousandSeparator="," error={amount > free ? `Only ${pkr(free)} is free` : undefined} onChange={(x) => setAmount(Number(x) || 0)} />
          : (mine?.items ?? []).map((i: any) => <NumberInput key={i.productId} w={150} label={i.name} description={`${i.free} free`} min={0} allowDecimal={false} error={(qty[i.productId] ?? 0) > i.free ? 'More than you hold' : undefined} value={qty[i.productId] ?? 0} onChange={(x) => setQty({ ...qty, [i.productId]: Number(x) || 0 })} />)}
        {deposit && <TextInput label={to === 'bank' ? 'Bank deposit reference' : 'JazzCash transaction ID (TID)'} description={GAP} value={tid} onChange={(e) => setTid(e.currentTarget.value)} />}
        <TextInput label="Note" description={GAP} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      </Group>
      <Actions mt="sm">
        <Text size="xs" c="dimmed" mr="auto">{rider ? 'Cash you collect from a rider is posted at once.' : deposit ? 'The accountant accepts it when the money shows in the account.' : 'It stays with you, in transit, until the receiver accepts it.'}</Text>
        <Button disabled={!ready} onClick={() => confirmAction(rider ? `Collect ${what} from ${rider.name}?` : `Hand over ${what} to ${receiver.name}?`, rider ? 'Count it first. It moves to your ledger at once.' : `It stays with you until it is accepted${deposit ? ' by the accountant' : ''}.`, 'Post handover', send, false)}>Post handover</Button></Actions>
    </Card>
  );
}
