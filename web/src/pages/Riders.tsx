import { useState } from 'react';
import { Alert, Anchor, Button, Group, Modal, NumberInput, ScrollArea, Select, SimpleGrid, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, patch } from '../api';
import { dateLabel, depositText, num, pkr, signed, timeLabel, todayPk, txLabel, waterText } from '../format';
import { Actions, Card, Csv, CustomerLink, Empty, Page, R, Stat, StatusBadge, Th, fail, ok } from '../components/ui';

/** One rider's day: every entry with the cash he held after it, and corrections until the admin closes that day. */
export default function Riders() {
  const [params, setParams] = useSearchParams();
  const riders = useQuery({ queryKey: ['riders'], queryFn: () => api<any[]>('/riders') });
  const id = params.get('rider') ?? riders.data?.[0]?.id ?? null, date = params.get('date') || todayPk();
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const { data: d } = useQuery({ queryKey: ['rider-day', id, date], queryFn: () => api(`/riders/${id}/activity`, { query: { date } }), enabled: !!id });
  const [edit, setEdit] = useState<string | null>(null);
  const code = 'cash:' + id;
  return (
    <Page title="Rider activity" actions={d && <Group justify="flex-end">
      <Button variant="outline" component={Link} to={`/ledgers?code=${encodeURIComponent(code)}`}>Cash ledger</Button>
      <Csv name={`rider-${d.rider.name}-${date}`} rows={() => d.rows.map((r: any) => ({ Date: date, Time: timeLabel(r.createdAt), ID: r.ref, Entry: txLabel(r.type), Customer: r.customer ? `${r.customer.name} · ${r.customer.number}` : '', Area: r.area ?? '', '19L': r.r19, '13L': r.r13, 'Open L': r.openL, Others: r.others, '19L empties': r.empties, Bill: r.bill, Cash: r.cash, 'Cash balance': r.balance, Edited: r.edited ? `${r.edited.by}: ${r.edited.reason ?? ''}` : '' }))} />
    </Group>}>
      <Group className="cb-bar" align="flex-end">
        <Select label="Rider" w={380} maw="100%" searchable allowDeselect={false} value={id} onChange={(v) => set('rider', v)} data={(riders.data ?? []).map((r) => ({ value: r.id, label: `${r.name} · ${r.areas.join(', ') || 'no area'} · holds ${pkr(r.free)}${r.active ? '' : ' · deactivated'}` }))} />
        <TextInput type="date" label="Date" value={date} max={todayPk()} onChange={(e) => set('date', e.currentTarget.value)} />
      </Group>
      {riders.data && !riders.data.length && <Empty>No riders yet. The owner adds them in Setup.</Empty>}
      {d && <>
        <SimpleGrid cols={{ base: 2, md: 4 }}>
          <Stat look="small" label="Opening cash" value={'PKR ' + signed(d.opening)} /><Stat look="small" label="Cash received" value={pkr(d.received)} color="green" /><Stat look="small" label="Cash collected from them" value={pkr(d.collected)} color="red" /><Stat look="small" label="Closing cash" value={'PKR ' + signed(d.closing)} sub={d.rider.transit && date === todayPk() ? `${pkr(d.rider.transit)} of it is sent, in transit` : undefined} />
          <Stat look="small" label="Deliveries · no QR" value={`${d.deliveries} · ${d.noQr}`} /><Stat look="small" label="19L · 13L · open water" value={`${num(d.r19)} · ${num(d.r13)} · ${num(d.openL)} L`} /><Stat look="small" label="19L empties back" value={num(d.empties)} /><Stat look="small" label="Billed" value={pkr(d.billed)} />
        </SimpleGrid>
        {d.closed && <Alert color="gray">The admin has closed {dateLabel(date)}, so these entries are locked. The owner can reopen the day in Day close.</Alert>}
        <Card flush><ScrollArea><Table miw={960} horizontalSpacing={8}>
          <Table.Thead><Table.Tr><Th>Time</Th><Th>ID</Th><Th>Entry</Th><Th>Customer</Th><Th>Area</Th><Th right>19L</Th><Th right>13L</Th><Th right>Open L</Th><Th right>19L empties</Th><Th right>Bill</Th><Th right>Cash</Th><Th right>Cash balance</Th><Th /></Table.Tr></Table.Thead>
          <Table.Tbody>
            <Table.Tr className="cb-total"><Table.Td colSpan={11}>Closing cash</Table.Td><R b>{signed(d.closing)}</R><Table.Td /></Table.Tr>
            {d.rows.map((r: any) => <Table.Tr key={r.id}>
              <Table.Td style={{ whiteSpace: 'nowrap' }}>{timeLabel(r.createdAt)}</Table.Td><Table.Td>{r.ref}</Table.Td>
              <Table.Td>{txLabel(r.type)}{r.others && <Text size="xs" c="dimmed">{r.others}</Text>}{r.edited && <Text size="xs" c="orange.8">Edited by {r.edited.by}, {dateLabel(r.edited.at)} {timeLabel(r.edited.at)}{r.edited.reason ? ` · ${r.edited.reason}` : ''}</Text>}</Table.Td>
              <Table.Td>{r.customer ? <CustomerLink c={r.customer} /> : r.given?.name || r.given?.phone ? <Text size="sm" c="dimmed">{[r.given.name, r.given.phone].filter(Boolean).join(' · ')}</Text> : r.type === 'noqrSale' ? <StatusBadge color="orange">Not allocated</StatusBadge> : <Text size="xs" c="dimmed">{r.note}</Text>}</Table.Td>
              <Table.Td>{r.area ?? '–'}</Table.Td><R>{r.r19 || '–'}</R><R>{r.r13 || '–'}</R><R>{r.openL || '–'}</R><R>{r.empties || '–'}</R><R>{r.bill ? num(r.bill) : '–'}</R><R c={r.cash < 0 ? 'red.7' : r.cash > 0 ? 'green' : undefined}>{r.cash ? signed(r.cash) : '–'}</R><R>{signed(r.balance)}</R>
              <Table.Td ta="right">{r.canEdit && <Button size="compact-xs" variant="outline" onClick={() => setEdit(r.id)}>Edit</Button>}</Table.Td>
            </Table.Tr>)}
            <Table.Tr c="dimmed" className="cb-opening"><Table.Td colSpan={11}>Opening cash</Table.Td><R>{signed(d.opening)}</R><Table.Td /></Table.Tr>
          </Table.Tbody>
        </Table></ScrollArea>{!d.rows.length && <Empty>No entries on this day.</Empty>}</Card>
      </>}
      {edit && <Correction id={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

/** Correct a delivery or payment. The balances shown follow what is typed; the API works them out again on saving. */
function Correction({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: f } = useQuery({ queryKey: ['correction', id], queryFn: () => api(`/deliveries/${id}/correction`), staleTime: 0, gcTime: 0 });
  const [v, setV] = useState<{ qty: Record<string, number>; empties: number; cash: number; deposit: number | null }>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!f) return null;
  const x = v ?? { qty: Object.fromEntries(f.items.map((i: any) => [i.productId, i.qty])), empties: f.empties19, cash: f.cash, deposit: null };
  const filled = x.qty.R19 ?? 0, bill = f.items.reduce((s: number, i: any) => s + (x.qty[i.productId] ?? 0) * i.rate, 0) + filled * f.offRate;
  const net = filled - Math.min(x.empties, filled), due = f.without.water + bill, depositDue = f.without.depositDue + net * f.depositRate;
  const water = Math.min(x.cash, Math.max(0, due)), usual = Math.min(x.cash - water, Math.max(0, depositDue)), deposit = Math.min(x.deposit ?? usual, x.cash);
  const after = { water: due - (x.cash - deposit), bottles: f.without.bottles + net, depositDue: depositDue - deposit }, extra = Math.max(0, x.empties - filled);
  const save = async () => {
    setBusy(true);
    try {
      await patch('/deliveries/' + id, { items: f.items.map((i: any) => ({ productId: i.productId, qty: x.qty[i.productId] ?? 0 })), empties19: x.empties, cash: x.cash, depositPart: x.deposit == null ? undefined : deposit, reason });
      ok(f.ref + ' corrected.'); ['rider-day', 'riders', 'dashboard', 'customer', 'stmt', 'bottles', 'ledger', 'customers'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose();
    } catch (e) { fail(e); }
    setBusy(false);
  };
  const line = (label: string, now: string, then: string) => <Table.Tr><Table.Td>{label}</Table.Td><R>{now}</R><R b>{then}</R></Table.Tr>;
  return (
    <Modal opened onClose={onClose} title={`Correct ${f.ref}`} size="lg"><Stack>
      <Text size="sm"><Anchor component={Link} to={'/customers/' + f.customer.id}>{f.customer.name} · {f.customer.number}</Anchor> · {dateLabel(f.date)} {timeLabel(f.createdAt)} · {f.by}</Text>
      {f.bottlesDecided && <Alert color="orange">The empties of this entry were already approved or rejected, so the 19L bottles and empties stay as they are.</Alert>}
      <SimpleGrid cols={{ base: 2, sm: 3 }}>
        {f.items.map((i: any) => <NumberInput className="cb-filled" key={i.productId} label={i.name} description={pkr(i.rate) + ' each'} min={0} allowDecimal={false} disabled={f.bottlesDecided && i.productId === 'R19'} value={x.qty[i.productId] ?? 0} onChange={(n) => setV({ ...x, qty: { ...x.qty, [i.productId]: Number(n) || 0 } })} />)}
        <NumberInput className="cb-empties" label="19L empties back" description="Taken from the customer" min={0} allowDecimal={false} disabled={f.bottlesDecided} value={x.empties} onChange={(n) => setV({ ...x, empties: Number(n) || 0 })} />
        <NumberInput className="cb-cash" label="Cash received (PKR)" description="From the customer" min={0} allowDecimal={false} value={x.cash} onChange={(n) => setV({ ...x, cash: Number(n) || 0 })} />
        <NumberInput className="cb-plain" label="Of it for deposit (PKR)" description="Water bill first, unless changed" min={0} max={x.cash} allowDecimal={false} value={deposit} onChange={(n) => setV({ ...x, deposit: Number(n) || 0 })} />
      </SimpleGrid>
      <Table verticalSpacing={4}><Table.Thead><Table.Tr><Th /><Th right>Now</Th><Th right>After the change</Th></Table.Tr></Table.Thead><Table.Tbody>
        {line('Bill of this entry', pkr(f.items.reduce((s: number, i: any) => s + i.qty * i.rate, 0) + (f.items.find((i: any) => i.productId === 'R19')?.qty ?? 0) * f.offRate), pkr(bill))}
        {line('Water balance', waterText(f.now.water), waterText(after.water))}
        {line('19L bottles on rent', num(f.now.bottles), f.bottlesDecided ? num(f.now.bottles) : num(after.bottles))}
        {line('Deposit', depositText(f.now.depositDue), f.bottlesDecided ? 'Worked out on saving' : depositText(after.depositDue))}
        {line('Credit limit', pkr(f.customer.creditLimit), after.water > f.customer.creditLimit ? 'Over the limit' : 'Within the limit')}
      </Table.Tbody></Table>
      {extra > 0 && !f.bottlesDecided && <Text size="sm" c="orange.8">{extra} more empties than filled bottles: they wait in Approvals and change nothing for the customer until then.</Text>}
      <TextInput label="Reason for the change" description="Kept with the old version in the audit trail." placeholder="Rider entered 4 instead of 3" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
      {f.history.length > 0 && <div><Text size="sm" fw={600}>Earlier versions</Text>{f.history.map((h: any, i: number) => <Text key={i} size="xs" c="dimmed">{h.note} · changed by {h.by}, {dateLabel(h.at)} {timeLabel(h.at)}{h.reason ? ` · ${h.reason}` : ''}</Text>)}</div>}
      <Actions><Button variant="default" onClick={onClose}>Cancel</Button><Button color="green" onClick={save} loading={busy} disabled={!v || reason.trim().length < 5}>Save correction</Button></Actions>
    </Stack></Modal>
  );
}
