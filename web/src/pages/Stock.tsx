import { useState } from 'react';
import { Button, Group, Modal, NumberInput, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { dateLabel, pkr, timeLabel, todayPk } from '../format';
import { Actions, Card, Empty, Page, fail, ok } from '../components/ui';
import { NewHandover } from './Handovers';

const TYPE: Record<string, string> = { stockPurchase: 'Bought', stockAdjust: 'Count corrected', stockHandover: 'Handover', bottleSale: 'Sold' };

/** Bottles for sale: who holds how many, stock bought, handed over and corrected. */
export default function Stock() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const owner = me!.role === 'OWNER';
  const { data } = useQuery({ queryKey: ['stock'], queryFn: () => api('/stock') });
  const [dialog, setDialog] = useState<'buy' | 'fix' | null>(null);
  const [holder, setHolder] = useState<string | null>(null);
  const [from, setFrom] = useState(todayPk().slice(0, 8) + '01');
  const [to, setTo] = useState(todayPk());
  const shown = holder ?? data?.places.find((p: any) => p.mine)?.holder ?? null;
  const moves = useQuery({ queryKey: ['stock', 'ledger', shown, from, to], queryFn: () => api(`/stock/${shown}/ledger`, { query: { from, to } }), enabled: !!shown && !!from && !!to });
  const refresh = () => ['stock', 'handovers', 'parties', 'accounts', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  if (!data) return null;
  const L = moves.data;
  return (
    <Page title="Stock" actions={owner && <Group justify="flex-end"><Button onClick={() => setDialog('buy')}>Add stock bought</Button><Button variant="outline" onClick={() => setDialog('fix')}>Correct a count</Button></Group>}>
      <Card flush>
        <Table><Table.Thead><Table.Tr><Table.Th>Held by</Table.Th>{data.products.map((p: any) => <Table.Th key={p.id} ta="right">{p.name}</Table.Th>)}</Table.Tr></Table.Thead>
          <Table.Tbody>{data.places.map((p: any) => <Table.Tr key={p.holder}><Table.Td>{p.name}{p.person && <Text span size="xs" c="dimmed"> · {p.person}</Text>}</Table.Td>{p.items.map((i: any) => <Table.Td key={i.productId} ta="right">{i.qty}{i.inTransit > 0 && <Text size="xs" c="orange">{i.inTransit} in transit</Text>}</Table.Td>)}</Table.Tr>)}</Table.Tbody></Table>
      </Card>
      <NewHandover only="STOCK" done={refresh} />
      <Card flush>
        <Group className="cb-card-head" justify="space-between" wrap="wrap"><Text fw={600} fz={15}>Movements</Text>
          <Group><Select value={shown} onChange={(v) => v && setHolder(v)} data={data.places.map((p: any) => ({ value: p.holder, label: p.name }))} aria-label="Held by" /><TextInput type="date" value={from} max={to} onChange={(e) => setFrom(e.currentTarget.value)} aria-label="From" /><TextInput type="date" value={to} min={from} max={todayPk()} onChange={(e) => setTo(e.currentTarget.value)} aria-label="To" /></Group></Group>
        {L && <Table><Table.Thead><Table.Tr><Table.Th>Date</Table.Th><Table.Th>Ref</Table.Th><Table.Th>Details</Table.Th>{L.products.map((p: any) => <Table.Th key={p.id} ta="right">{p.name}</Table.Th>)}</Table.Tr></Table.Thead><Table.Tbody>
          <Table.Tr c="dimmed" className="cb-opening"><Table.Td colSpan={3}>Opening</Table.Td>{L.products.map((p: any) => <Table.Td key={p.id} ta="right">{L.opening[p.id]}</Table.Td>)}</Table.Tr>
          {L.rows.map((r: any) => <Table.Tr key={r.ref}><Table.Td>{dateLabel(r.date)}</Table.Td><Table.Td>{r.ref}</Table.Td><Table.Td>{TYPE[r.type] ?? r.type}{r.other ? ' · ' + r.other : ''}<Text size="xs" c="dimmed">{r.type === 'stockAdjust' || r.type === 'stockPurchase' ? r.note + ' · ' : ''}{r.by}, {timeLabel(r.createdAt)}</Text></Table.Td>{L.products.map((p: any) => { const v = r.change[p.id]; return <Table.Td key={p.id} ta="right" c={v > 0 ? 'green' : v < 0 ? 'red' : 'dimmed'}>{v ? (v > 0 ? '+' : '−') + Math.abs(v) : ''}</Table.Td>; })}</Table.Tr>)}
          <Table.Tr className="cb-total"><Table.Td colSpan={3}>Closing</Table.Td>{L.products.map((p: any) => <Table.Td key={p.id} ta="right">{L.closing[p.id]}</Table.Td>)}</Table.Tr>
        </Table.Tbody></Table>}
        {L && !L.rows.length && <Empty>No movements in these days.</Empty>}
      </Card>
      {dialog === 'buy' && <Buy products={data.products} onClose={(saved) => { setDialog(null); if (saved) refresh(); }} />}
      {dialog === 'fix' && <Fix data={data} onClose={(saved) => { setDialog(null); if (saved) refresh(); }} />}
    </Page>
  );
}

function Buy({ products, onClose }: { products: any[]; onClose: (saved?: boolean) => void }) {
  const [q, setQ] = useState<Record<string, { qty: number; cost: number }>>({});
  const [paidFrom, setPaidFrom] = useState<string | null>('cash');
  const [note, setNote] = useState('');
  const items = products.map((p) => ({ productId: p.id, ...(q[p.id] ?? { qty: 0, cost: 0 }) })).filter((i) => i.qty);
  const total = items.reduce((s, i) => s + i.qty * i.cost, 0);
  const set = (id: string, k: 'qty' | 'cost', v: any) => setQ({ ...q, [id]: { ...(q[id] ?? { qty: 0, cost: 0 }), [k]: Number(v) || 0 } });
  return (
    <Modal opened onClose={() => onClose()} title="Add stock bought" size="lg"><Stack>
      <Text size="sm" c="dimmed">It goes to the Master branch. Hand it over to a branch from there. For stock you already own, enter the cost as 0.</Text>
      {products.map((p) => <Group key={p.id} grow><NumberInput label={p.name + ', how many'} min={0} value={q[p.id]?.qty ?? 0} onChange={(v) => set(p.id, 'qty', v)} /><NumberInput label="Cost of each (PKR)" min={0} value={q[p.id]?.cost ?? 0} onChange={(v) => set(p.id, 'cost', v)} /></Group>)}
      <Group grow><Select label="Paid from" value={paidFrom} onChange={setPaidFrom} disabled={!total} data={[{ value: 'cash', label: 'My cash' }, { value: 'jazz', label: 'JazzCash' }, { value: 'bank', label: 'Bank' }]} /><TextInput label="Note" placeholder="Supplier, bill number" value={note} onChange={(e) => setNote(e.currentTarget.value)} /></Group>
      <Group justify="space-between"><Text fw={600}>Total {pkr(total)}</Text><Actions><Button variant="default" onClick={() => onClose()}>Cancel</Button><Button disabled={!items.length} onClick={async () => { try { const r = await post('/stock/purchases', { items, paidFrom, note: note || undefined }); ok(r.ref + ' saved.'); onClose(true); } catch (e) { fail(e); } }}>Save</Button></Actions></Group>
    </Stack></Modal>
  );
}

function Fix({ data, onClose }: { data: any; onClose: (saved?: boolean) => void }) {
  const [holder, setHolder] = useState<string | null>(null);
  const [productId, setProduct] = useState<string | null>(data.products[0]?.id ?? null);
  const [count, setCount] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const now = data.places.find((p: any) => p.holder === holder)?.items.find((i: any) => i.productId === productId)?.qty ?? 0;
  const change = count === '' ? 0 : count - now;
  return (
    <Modal opened onClose={() => onClose()} title="Correct a count"><Stack>
      <Select label="Held by" value={holder} onChange={setHolder} data={data.places.map((p: any) => ({ value: p.holder, label: p.name }))} />
      <Select label="Item" value={productId} onChange={setProduct} data={data.products.map((p: any) => ({ value: p.id, label: p.name }))} />
      <NumberInput label="Counted" description={holder ? `${now} as per the books` : undefined} min={0} value={count} onChange={(v) => setCount(v === '' ? '' : Number(v))} />
      <TextInput label="Reason" placeholder="2 broken while unloading" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
      {holder && change !== 0 && <Text size="sm">{change > 0 ? `Adds ${change}` : `Removes ${-change}`}.</Text>}
      <Actions><Button variant="default" onClick={() => onClose()}>Cancel</Button><Button disabled={!holder || !change || reason.trim().length < 5} onClick={async () => { try { const r = await post('/stock/adjustments', { holder, productId, qty: change, reason }); ok(r.ref + ' saved.'); onClose(true); } catch (e) { fail(e); } }}>Save</Button></Actions>
    </Stack></Modal>
  );
}
