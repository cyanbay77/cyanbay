import { useEffect, useState } from 'react';
import { Alert, Button, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, patch, post } from '../api';
import { dateLabel, depositText, num, pkr, timeLabel, txLabel, waterText } from '../format';
import { Actions, R, Th, fail, ok } from '../components/ui';
import CustomerPicker from '../components/CustomerPicker';

type Item = { productId: string; qty: number; cost?: number };
type Form = any;

const refresh = (qc: ReturnType<typeof useQueryClient>) =>
  ['register', 'stmt', 'customer', 'ledger', 'accounts', 'dashboard', 'riders', 'rider-day', 'stock', 'audit', 'day-close'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

/** Owner: correct a Register entry. Preview first, then save with a reason. The TX number stays. */
export default function RegisterEdit({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: f, error } = useQuery({ queryKey: ['register-edit', id], queryFn: () => api<Form>('/register/' + id + '/edit'), staleTime: 0, gcTime: 0 });
  const [v, setV] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (f && !v) setV(start(f)); }, [f]); // eslint-disable-line
  if (error) return <Modal opened onClose={onClose} title="Edit entry"><Alert color="red">{(error as Error).message}</Alert></Modal>;
  if (!f || !v) return <Modal opened onClose={onClose} title="Edit entry"><Text size="sm">Loading…</Text></Modal>;

  const body = () => payload(f, v);
  const show = async () => {
    setBusy(true);
    try { setPreview(await post('/register/' + id + '/preview', body())); }
    catch (e) { fail(e); }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    try {
      await patch('/register/' + id, { ...body(), reason });
      ok(f.ref + ' updated.'); refresh(qc); onClose();
    } catch (e) { fail(e); }
    setBusy(false);
  };

  return (
    <Modal opened onClose={onClose} title={`Edit ${f.ref}`} size="lg"><Stack>
      <Text size="sm">{txLabel(f.type)} · {dateLabel(f.date)} {timeLabel(f.createdAt)} · {f.by}{f.customer ? ` · ${f.customer.name} · ${f.customer.number}` : ''}</Text>
      {f.blocked && <Alert color="orange">{f.blocked}</Alert>}
      {!f.blocked && <>
        <Fields f={f} v={v} setV={setV} />
        <Group>
          <Button variant="default" onClick={show} loading={busy}>Preview</Button>
        </Group>
        {preview && <Preview preview={preview} />}
        <TextInput label="Reason for the change" description="Kept with the old version in the audit trail." placeholder="Rider entered 4 instead of 3" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
      </>}
      {f.history?.length > 0 && <div><Text size="sm" fw={600}>Earlier versions</Text>{f.history.map((h: any, i: number) => <Text key={i} size="xs" c="dimmed">{h.note} · changed by {h.by}, {dateLabel(h.at)} {timeLabel(h.at)}{h.reason ? ` · ${h.reason}` : ''}</Text>)}</div>}
      <Actions>
        <Button variant="default" onClick={onClose}>Cancel</Button>
        {!f.blocked && <Button color="green" onClick={save} loading={busy} disabled={reason.trim().length < 5}>Save</Button>}
      </Actions>
    </Stack></Modal>
  );
}

function start(f: Form) {
  const qty = Object.fromEntries((f.products ?? []).map((p: any) => [p.productId, (f.items ?? []).filter((i: Item) => i.productId === p.productId).reduce((s: number, i: Item) => s + i.qty, 0)]));
  const cost = Object.fromEntries((f.items ?? []).map((i: Item) => [i.productId, i.cost ?? 0]));
  const handoverItems = Object.fromEntries(((f.handover?.items ?? f.items ?? []) as Item[]).map((i) => [i.productId, i.qty]));
  return {
    qty, cost, empties: f.empties19 ?? 0, cash: f.cash ?? 0, deposit: f.depositPart ?? 0, amount: f.handover?.amount ?? f.amount ?? 0,
    customerId: f.customer?.id ?? null, category: f.category, note: f.note ?? '', reference: f.reference ?? '', tid: f.tid ?? f.handover?.tid ?? '',
    bottles: f.qty ?? 0, name: f.name ?? '', phone: f.phone ?? '', paidFrom: f.paidFrom ?? 'cash', dir: f.dir ?? 'in', bill: f.bill ?? f.amount ?? 0,
    stockQty: f.stockQty ?? 0, stockProduct: f.stockProduct, handoverItems, lines: (f.lines ?? []).map((l: any) => ({ account: l.account, debit: l.debit || undefined, credit: l.credit || undefined })),
  };
}

function payload(f: Form, v: any) {
  const items: Item[] = (f.products ?? []).map((p: any) => ({ productId: p.productId, qty: v.qty[p.productId] ?? 0, cost: v.cost[p.productId] ?? 0 })).filter((i: Item) => i.qty);
  if (f.kind === 'delivery') return { items: items.map(({ productId, qty }: Item) => ({ productId, qty })), empties19: v.empties, cash: v.cash, depositPart: v.deposit };
  if (f.kind === 'noqrSale') return { items: items.map(({ productId, qty }: Item) => ({ productId, qty })), empties19: v.empties, cash: v.cash, name: v.name, phone: v.phone };
  if (f.kind === 'counterSale' || f.kind === 'bottleSale') {
    const refill = f.kind === 'counterSale', walkIn = !v.customerId;
    return { items: items.map(({ productId, qty }: Item) => ({ productId, qty })), cash: walkIn && refill ? v.bill : v.cash, customerId: v.customerId, ...(refill ? { bill: v.bill } : {}) };
  }
  if (f.kind === 'branchPayment') return { amount: v.amount, customerId: v.customerId };
  if (f.kind === 'expense') return { amount: v.amount, category: v.category, note: v.note };
  if (f.kind === 'bank') return { amount: v.amount, reference: v.reference, customerId: v.customerId, category: v.category, note: v.note };
  if (f.kind === 'handover') return { amount: v.amount, tid: v.tid };
  if (f.kind === 'stockHandover') return { items: (f.products ?? []).map((p: any) => ({ productId: p.productId, qty: v.handoverItems[p.productId] ?? 0 })).filter((i: Item) => i.qty) };
  if (f.kind === 'rental') return { qty: v.bottles, cash: v.cash };
  if (f.kind === 'refund') return { amount: v.amount };
  if (f.kind === 'bottlesBack') return { qty: v.bottles };
  if (f.kind === 'adjust') return { amount: v.amount, dir: v.dir, note: v.note };
  if (f.kind === 'journal') return { lines: v.lines, note: v.note };
  if (f.kind === 'stockPurchase') return { items, paidFrom: v.paidFrom, note: v.note };
  if (f.kind === 'stockAdjust') return { items: [{ productId: v.stockProduct, qty: Math.abs(v.stockQty) }], qty: v.stockQty, note: v.note };
  return {};
}

function Fields({ f, v, setV }: { f: Form; v: any; setV: (v: any) => void }) {
  const n = (label: string, key: string, extra: object = {}) => <NumberInput label={label} min={0} allowDecimal={false} value={v[key]} onChange={(x) => setV({ ...v, [key]: Number(x) || 0 })} {...extra} />;
  if (f.kind === 'delivery' || f.kind === 'noqrSale') return (
    <SimpleGrid cols={{ base: 2, sm: 3 }}>
      {(f.products ?? []).map((p: any) => <NumberInput key={p.productId} label={p.name} description={p.rate != null ? pkr(p.rate) + ' each' : undefined} min={0} allowDecimal={false} value={v.qty[p.productId] ?? 0} onChange={(x) => setV({ ...v, qty: { ...v.qty, [p.productId]: Number(x) || 0 } })} />)}
      {n('19L empties back', 'empties')}
      {n('Cash received (PKR)', 'cash')}
      {f.kind === 'delivery' && n('Of it for deposit (PKR)', 'deposit', { max: v.cash })}
      {f.kind === 'noqrSale' && <TextInput label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.currentTarget.value })} />}
      {f.kind === 'noqrSale' && <TextInput label="Mobile" value={v.phone} onChange={(e) => setV({ ...v, phone: e.currentTarget.value })} />}
    </SimpleGrid>
  );
  if (f.kind === 'counterSale' || f.kind === 'bottleSale') {
    const listBill = (f.products ?? []).reduce((s: number, p: any) => s + (v.qty[p.productId] ?? 0) * (p.rate ?? 0), 0);
    const openQty = v.qty.OPEN ?? 0, minBill = Math.max(1, listBill - 10), maxBill = listBill + 10;
    const setQty = (id: string, qty: number) => {
      const next = { ...v.qty, [id]: qty };
      const bill = (f.products ?? []).reduce((s: number, p: any) => s + (next[p.productId] ?? 0) * (p.rate ?? 0), 0);
      setV({ ...v, qty: next, bill });
    };
    return (
      <Stack>
        <CustomerPicker value={v.customerId} onChange={(id) => setV({ ...v, customerId: id })} label="Customer (leave empty for a walk-in)" />
        <SimpleGrid cols={{ base: 2, sm: 3 }}>
          {(f.products ?? []).map((p: any) => <NumberInput key={p.productId} label={p.name} description={p.rate != null ? pkr(p.rate) + ' each' : undefined} min={0} allowDecimal={false} value={v.qty[p.productId] ?? 0} onChange={(x) => setQty(p.productId, Number(x) || 0)} />)}
          {n('Cash received (PKR)', 'cash')}
          {f.kind === 'counterSale' && openQty > 0 && <NumberInput label="Charge (PKR)" description={`Calculated ${pkr(listBill)}. Open litres can be PKR 10 more or less, from ${pkr(minBill)} to ${pkr(maxBill)}.`} min={minBill} max={maxBill} allowDecimal={false} value={v.bill} onChange={(x) => setV({ ...v, bill: Number(x) || 0 })} />}
        </SimpleGrid>
      </Stack>
    );
  }
  if (f.kind === 'branchPayment') return <Stack><CustomerPicker value={v.customerId} onChange={(id) => setV({ ...v, customerId: id })} />{n('Cash received (PKR)', 'amount')}</Stack>;
  if (f.kind === 'expense') return <Stack>{n('Amount (PKR)', 'amount')}<Select label="Category" data={(f.categories ?? []).map((c: any) => ({ value: c.code, label: c.name }))} value={v.category} onChange={(c) => setV({ ...v, category: c })} /><TextInput label="Note" value={v.note} onChange={(e) => setV({ ...v, note: e.currentTarget.value })} /></Stack>;
  if (f.kind === 'bank') return (
    <Stack>
      {n('Amount (PKR)', 'amount')}
      <TextInput label="Reference" value={v.reference} onChange={(e) => setV({ ...v, reference: e.currentTarget.value })} />
      {f.type === 'payment' && <CustomerPicker value={v.customerId} onChange={(id) => setV({ ...v, customerId: id })} />}
      {f.type === 'expense' && <Select label="Category" data={(f.categories ?? []).map((c: any) => ({ value: c.code, label: c.name }))} value={v.category} onChange={(c) => setV({ ...v, category: c })} />}
      <TextInput label="Note" value={v.note} onChange={(e) => setV({ ...v, note: e.currentTarget.value })} />
    </Stack>
  );
  if (f.kind === 'handover') return <SimpleGrid cols={2}>{n('Amount (PKR)', 'amount')}<TextInput label="JazzCash or bank reference" value={v.tid} onChange={(e) => setV({ ...v, tid: e.currentTarget.value })} /></SimpleGrid>;
  if (f.kind === 'stockHandover') return <SimpleGrid cols={{ base: 2, sm: 3 }}>{(f.products ?? []).map((p: any) => <NumberInput key={p.productId} label={p.name} min={0} allowDecimal={false} value={v.handoverItems[p.productId] ?? 0} onChange={(x) => setV({ ...v, handoverItems: { ...v.handoverItems, [p.productId]: Number(x) || 0 } })} />)}</SimpleGrid>;
  if (f.kind === 'rental') return <SimpleGrid cols={2}>{n('Bottles', 'bottles')}{n('Deposit received (PKR)', 'cash')}</SimpleGrid>;
  if (f.kind === 'refund') return n('Cash given (PKR)', 'amount');
  if (f.kind === 'bottlesBack') return n('Bottles received back', 'bottles');
  if (f.kind === 'adjust') return <Stack>{n('Amount (PKR)', 'amount')}<Select label="Direction" data={[{ value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }]} value={v.dir} onChange={(d) => setV({ ...v, dir: d })} /><TextInput label="Note" value={v.note} onChange={(e) => setV({ ...v, note: e.currentTarget.value })} /></Stack>;
  if (f.kind === 'journal') return (
    <Stack>
      <TextInput label="Note" value={v.note} onChange={(e) => setV({ ...v, note: e.currentTarget.value })} />
      {v.lines.map((l: any, i: number) => (
        <Group key={i} grow>
          <Select searchable data={(f.accounts ?? []).map((a: any) => ({ value: a.code, label: `${a.code} · ${a.name}` }))} value={l.account} onChange={(a) => setV({ ...v, lines: v.lines.map((x: any, j: number) => j === i ? { ...x, account: a } : x) })} />
          <NumberInput placeholder="Debit" min={0} allowDecimal={false} value={l.debit ?? ''} onChange={(x) => setV({ ...v, lines: v.lines.map((y: any, j: number) => j === i ? { account: y.account, debit: Number(x) || 0, credit: undefined } : y) })} />
          <NumberInput placeholder="Credit" min={0} allowDecimal={false} value={l.credit ?? ''} onChange={(x) => setV({ ...v, lines: v.lines.map((y: any, j: number) => j === i ? { account: y.account, credit: Number(x) || 0, debit: undefined } : y) })} />
        </Group>
      ))}
      <Button variant="default" onClick={() => setV({ ...v, lines: [...v.lines, { account: f.accounts?.[0]?.code, debit: 0 }] })}>Add line</Button>
    </Stack>
  );
  if (f.kind === 'stockPurchase') return (
    <Stack>
      <SimpleGrid cols={{ base: 2, sm: 3 }}>{(f.products ?? []).map((p: any) => <div key={p.productId}><NumberInput label={p.name} min={0} allowDecimal={false} value={v.qty[p.productId] ?? 0} onChange={(x) => setV({ ...v, qty: { ...v.qty, [p.productId]: Number(x) || 0 } })} /><NumberInput label="Cost each" min={0} allowDecimal={false} value={v.cost[p.productId] ?? 0} onChange={(x) => setV({ ...v, cost: { ...v.cost, [p.productId]: Number(x) || 0 } })} /></div>)}</SimpleGrid>
      <Select label="Paid from" data={[{ value: 'cash', label: 'Cash' }, { value: 'jazz', label: 'JazzCash' }, { value: 'bank', label: 'Bank' }]} value={v.paidFrom} onChange={(p) => setV({ ...v, paidFrom: p })} />
      <TextInput label="Note" value={v.note} onChange={(e) => setV({ ...v, note: e.currentTarget.value })} />
    </Stack>
  );
  if (f.kind === 'stockAdjust') return <Stack><Select label="Product" data={(f.products ?? []).map((p: any) => ({ value: p.productId, label: p.name }))} value={v.stockProduct} onChange={(p) => setV({ ...v, stockProduct: p })} /><NumberInput label="Quantity (negative removes)" allowDecimal={false} value={v.stockQty} onChange={(x) => setV({ ...v, stockQty: Number(x) || 0 })} /><TextInput label="Reason" value={v.note} onChange={(e) => setV({ ...v, note: e.currentTarget.value })} /></Stack>;
  return <Text size="sm">This entry cannot be edited.</Text>;
}

function Preview({ preview }: { preview: any }) {
  const line = (label: string, now: string, then: string) => <Table.Tr><Table.Td>{label}</Table.Td><R>{now}</R><R b>{then}</R></Table.Tr>;
  const b = preview.before, a = preview.after;
  return (
    <Stack gap={6}>
      <Text size="sm" fw={600}>Preview</Text>
      <Table verticalSpacing={4}><Table.Thead><Table.Tr><Th /><Th right>Now</Th><Th right>After the change</Th></Table.Tr></Table.Thead><Table.Tbody>
        {line('Amount', num(b.amount), num(a.amount))}
        {b.customer && line('Water balance', waterText(b.customer.water), waterText(a.customer?.water))}
        {b.customer && line('19L bottles', num(b.customer.bottles), num(a.customer?.bottles))}
        {b.customer && line('Deposit', depositText(b.customer.due), depositText(a.customer?.due))}
        {(b.cash ?? []).map((c: any) => line(c.code, num(c.balance), num((a.cash ?? []).find((x: any) => x.code === c.code)?.balance)))}
      </Table.Tbody></Table>
      <Table verticalSpacing={4}><Table.Thead><Table.Tr><Th>Account</Th><Th right>Debit</Th><Th right>Credit</Th></Table.Tr></Table.Thead>
        <Table.Tbody>{(a.lines ?? []).map((l: any, i: number) => <Table.Tr key={i}><Table.Td>{l.name}</Table.Td><R>{l.debit ? num(l.debit) : ''}</R><R>{l.credit ? num(l.credit) : ''}</R></Table.Tr>)}</Table.Tbody>
      </Table>
    </Stack>
  );
}
