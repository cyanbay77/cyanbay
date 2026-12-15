import { useState } from 'react';
import { Alert, Button, Group, NumberInput, SegmentedControl, Select, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { custLabel, depositText, pkr, waterText } from '../format';
import { Card, confirmAction, fail, ok } from '../components/ui';
import CustomerPicker from '../components/CustomerPicker';
import { SendCash } from './Handovers';

function useCustomer(id: string | null) {
  return useQuery({ queryKey: ['cust-num', id], queryFn: async () => { const c = await api(`/customers/${id}`); return api(`/customers/by-number/${c.number}`); }, enabled: !!id });
}

/** Branch counter: account customer (scan/search) or walk-in, at the branch's counter prices. */
export function Counter() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const prices = useQuery({ queryKey: ['branch-prices', me!.branch?.id], queryFn: () => api(`/setup/branches/${me!.branch!.id}/prices`) });
  const [who, setWho] = useState('walkin');
  const [cust, setCust] = useState<string | null>(null);
  const c = useCustomer(who === 'account' ? cust : null);
  const [q, setQ] = useState<Record<string, number>>({ R19: 0, R13: 0, OPEN: 0 });
  const [cash, setCash] = useState<number | ''>('');
  const p = prices.data?.prices ?? {};
  const bill = (q.R19 || 0) * (p.R19 ?? 0) + (q.R13 || 0) * (p.R13 ?? 0) + (q.OPEN || 0) * (p.OPEN ?? 0);
  const cashN = who === 'walkin' ? bill : cash === '' ? 0 : cash;
  const save = () => confirmAction('Save counter sale?', `${[q.R19 && q.R19 + ' × 19L', q.R13 && q.R13 + ' × 13L', q.OPEN && q.OPEN + ' L open water'].filter(Boolean).join(' · ')} · bill ${pkr(bill)} · cash ${pkr(cashN)}`, 'Save', async () => {
    try {
      const r = await post('/branch/counter-sales', { customerId: who === 'account' ? cust : undefined, items: Object.entries(q).filter(([, v]) => v > 0).map(([productId, qty]) => ({ productId, qty })), cash: cashN });
      ok(`${r.ref} saved · bill ${pkr(r.bill)}`); setQ({ R19: 0, R13: 0, OPEN: 0 }); setCash(''); qc.invalidateQueries({ queryKey: ['cust-num'] }); qc.invalidateQueries({ queryKey: ['accounts'] });
    } catch (e) { fail(e); }
  }, false);
  return (
    <Stack>
      <SegmentedControl fullWidth value={who} onChange={setWho} data={[{ value: 'walkin', label: 'Walk-in' }, { value: 'account', label: 'Account customer' }]} />
      {who === 'account' && <CustomerPicker value={cust} onChange={(id) => setCust(id)} status="ACTIVE" />}
      {c.data && <Card><Text fw={600}>{custLabel(c.data)}</Text><Text size="sm">{waterText(c.data.waterBalance)} · {c.data.bottles} bottles · {depositText(c.data.depositDue)}</Text></Card>}
      <Card><Stack>
        <NumberInput label={`19L refill (${pkr(p.R19)})`} value={q.R19} min={0} onChange={(x) => setQ({ ...q, R19: Number(x) || 0 })} />
        <NumberInput label={`13L refill (${pkr(p.R13)})`} value={q.R13} min={0} onChange={(x) => setQ({ ...q, R13: Number(x) || 0 })} />
        <NumberInput label={`Open water, litres (${pkr(p.OPEN)} / L)`} value={q.OPEN} min={0} onChange={(x) => setQ({ ...q, OPEN: Number(x) || 0 })} />
        <Text fw={700} fz="lg">Bill {pkr(bill)}</Text>
        {who === 'account' ? <NumberInput label="Cash received (can be 0)" value={cash} min={0} onChange={(x) => setCash(x === '' ? '' : Number(x))} /> : <Text size="sm" c="dimmed">Walk-in customers pay the full amount.</Text>}
        <Button size="lg" disabled={!bill || (who === 'account' && !cust)} onClick={save}>Save</Button>
      </Stack></Card>
    </Stack>
  );
}

/** Rent out 19L bottles with deposit, or receive rented bottles back (sent for approval). */
export function Rentals() {
  const [mode, setMode] = useState('out');
  const [cust, setCust] = useState<string | null>(null);
  const c = useCustomer(cust);
  const [qty, setQty] = useState(1);
  const [cash, setCash] = useState<number | ''>('');
  const rate = c.data?.prices?.DEP ?? 0;
  return (
    <Stack>
      <SegmentedControl fullWidth value={mode} onChange={setMode} data={[{ value: 'out', label: 'Rent out' }, { value: 'back', label: 'Bottles back' }]} />
      <CustomerPicker value={cust} onChange={(id) => setCust(id)} />
      {c.data && <Card><Text fw={600}>{custLabel(c.data)}</Text><Text size="sm">{c.data.bottles} bottles with customer · {depositText(c.data.depositDue)}</Text></Card>}
      <Card><Stack>
        <NumberInput label="19L bottles" value={qty} min={1} onChange={(x) => setQty(Number(x) || 1)} />
        {mode === 'out' ? <>
          <NumberInput label={`Deposit received (needed ${pkr(qty * rate)})`} value={cash === '' ? qty * rate : cash} min={0} onChange={(x) => setCash(x === '' ? '' : Number(x))} />
          <Button size="lg" disabled={!cust} onClick={() => confirmAction('Rent out bottles?', `${qty} × 19L to ${c.data?.name} · deposit ${pkr(cash === '' ? qty * rate : cash)}`, 'Save', async () => { try { const r = await post('/branch/rentals', { customerId: cust, qty, cash: cash === '' ? qty * rate : cash }); ok(`${r.ref} saved.`); setCash(''); c.refetch(); } catch (e) { fail(e); } }, false)}>Save</Button>
        </> : <>
          <Alert color="orange">The owner or admin approves the return (bottles and deposit amount) before the customer's statement changes.</Alert>
          <Button size="lg" disabled={!cust} onClick={() => confirmAction('Record bottles back?', `${qty} × 19L from ${c.data?.name}`, 'Save', async () => { try { const r = await post('/branch/rental-returns', { customerId: cust, qty }); ok(r.message); } catch (e) { fail(e); } }, false)}>Save</Button>
        </>}
      </Stack></Card>
    </Stack>
  );
}

/** Cash with me, expenses, hand over to the admin or owner. */
export function RepCash() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const L = useQuery({ queryKey: ['my-cash'], queryFn: () => api(`/ledger/accounts/cash:${me!.id}`) });
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/expense-categories') });
  const hos = useQuery({ queryKey: ['handovers'], queryFn: () => api<any[]>('/handovers') });
  const [cat, setCat] = useState<string | null>(null);
  const [amount, setAmount] = useState<number>(0);
  const [note, setNote] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['my-cash'] }); qc.invalidateQueries({ queryKey: ['handovers'] }); };
  return (
    <Stack>
      <Card><Text c="dimmed" size="sm">Cash with me</Text><Text fw={700} fz={28}>{pkr(L.data?.closing ?? 0)}</Text></Card>
      <SendCash done={refresh} />
      {(hos.data ?? []).filter((h) => h.status === 'OPEN').map((h) => <Card key={h.id}><Group justify="space-between"><Text size="sm">{h.ref} · {pkr(h.amount)} to {h.to} · waiting</Text>{h.canCancel && <Button size="xs" color="red" variant="light" onClick={() => confirmAction('Cancel this handover?', 'The cash stays with you.', 'Cancel handover', async () => { try { await post(`/handovers/${h.id}/cancel`); refresh(); } catch (e) { fail(e); } })}>Cancel</Button>}</Group></Card>)}
      <Card><Stack>
        <Text fw={600}>Expense paid from my cash</Text>
        <Select label="Category" value={cat} onChange={setCat} data={(cats.data ?? []).map((c) => ({ value: c.code, label: c.name }))} />
        <NumberInput label="Amount (PKR)" value={amount} min={1} onChange={(x) => setAmount(Number(x) || 0)} />
        <TextInput label="What for" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <Button disabled={!cat || !amount} onClick={() => confirmAction('Save expense?', `${pkr(amount)} · ${note}`, 'Save', async () => { try { await post('/expenses', { amount, category: cat, note }); ok('Expense saved.'); setAmount(0); setNote(''); refresh(); } catch (e) { fail(e); } }, false)}>Save expense</Button>
      </Stack></Card>
    </Stack>
  );
}

/** Branch rep: today's meter reading (information only; the owner sees it against litres sold). */
export function RepMeter() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const branchId = me!.branch?.id;
  const list = useQuery({ queryKey: ['meter', branchId], queryFn: () => api<any[]>('/reports/meter'), enabled: !!branchId });
  const [reading, setReading] = useState<number | ''>('');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const mine = (list.data ?? []).find((r) => r.date === today);
  const last = (list.data ?? []).find((r) => r.date < today);
  if (!branchId) return null;
  return (
    <Card><Stack gap="xs">
      <Text fw={600}>Meter reading</Text>
      {mine ? <Text size="sm">Today: <b>{mine.reading.toLocaleString('en-US')} L</b> (by {mine.by}). Save again to correct it.</Text> : <Text size="sm" c="dimmed">Read the meter before you close.{last ? ` Last: ${last.reading.toLocaleString('en-US')} L.` : ''}</Text>}
      <Group align="flex-end"><NumberInput label="Meter (litres)" value={reading} min={0} thousandSeparator="," onChange={(v) => setReading(v === '' ? '' : Number(v))} style={{ flex: 1 }} />
        <Button disabled={reading === ''} onClick={() => confirmAction('Save meter reading?', `${Number(reading).toLocaleString('en-US')} L`, 'Save', async () => { try { await post('/reports/meter', { branchId, reading }); ok('Meter reading saved.'); setReading(''); qc.invalidateQueries({ queryKey: ['meter'] }); } catch (e) { fail(e); } }, false)}>Save</Button></Group>
    </Stack></Card>
  );
}
