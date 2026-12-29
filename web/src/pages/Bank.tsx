import { useState } from 'react';
import { Button, Group, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { pkr, todayPk } from '../format';
import { Actions, Card, Empty, Page, Stat, confirmAction, fail, ok } from '../components/ui';
import { custLabel, dateLabel } from '../format';
import CustomerPicker from '../components/CustomerPicker';

/** Accountant / owner: JazzCash and bank receipts, expenses and transfers to the owner. The admin only looks. */
export default function Bank() {
  const qc = useQueryClient();
  const can = useAuth().me!.role !== 'ADMIN';
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/ledger/accounts') });
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/expense-categories'), enabled: can });
  const [acc, setAcc] = useState('jazz');
  const [kind, setKind] = useState('receipt');
  const [amount, setAmount] = useState<number>(0);
  const [cust, setCust] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayPk());
  const bal = (c: string) => accounts.data?.find((a) => a.code === c)?.balance ?? 0;
  const save = () => confirmAction('Save this entry?', `${acc === 'jazz' ? 'JazzCash' : 'Bank'} · ${kind === 'receipt' ? 'money in' : kind === 'expense' ? 'expense' : 'transfer to the owner'} · ${pkr(amount)}`, 'Save', async () => {
    try {
      const r = await post('/bank-entries', { account: acc, kind, amount, customerId: kind === 'receipt' ? cust ?? undefined : undefined, category: kind === 'expense' ? cat : undefined, reference: ref || undefined, note: note || undefined, postingDate: date });
      ok(`${r.ref} saved.${r.split ? ` Water ${pkr(r.split.water)}, deposit ${pkr(r.split.deposit)}, advance ${pkr(r.split.advance)}.` : ''}`);
      setAmount(0); setRef(''); setNote(''); setCust(null);
      qc.invalidateQueries({ queryKey: ['accounts'] });
    } catch (e) { fail(e); }
  }, false);
  return (
    <Page title="JazzCash & bank">
      <SimpleGrid cols={{ base: 1, sm: 2 }}><Stat label="JazzCash" value={pkr(bal('jazz'))} link="Open ledger" to="/ledgers?code=jazz" /><Stat label="Bank" value={pkr(bal('bank'))} link="Open ledger" to="/ledgers?code=bank" /></SimpleGrid>
      <Notices can={can} />
      {can && <Card>
        <Stack>
          <Text fw={600} fz={15}>New transaction or expense</Text>
          <Group wrap="wrap" gap={20}>
            <SegmentedControl value={acc} onChange={setAcc} data={[{ value: 'jazz', label: 'JazzCash' }, { value: 'bank', label: 'Bank' }]} />
            <SegmentedControl value={kind} onChange={setKind} data={[{ value: 'receipt', label: 'Money in' }, { value: 'expense', label: 'Expense' }, { value: 'toOwner', label: 'Transfer to owner' }]} />
          </Group>
          <Group grow wrap="wrap">
            <NumberInput label="Amount (PKR)" value={amount} min={1} onChange={(x) => setAmount(Number(x) || 0)} />
            <TextInput type="date" label="Posting date" value={date} onChange={(e) => setDate(e.currentTarget.value)} />
            <TextInput label="Transaction ID / reference" value={ref} onChange={(e) => setRef(e.currentTarget.value)} />
          </Group>
          {kind === 'receipt' && <CustomerPicker value={cust} onChange={(id) => setCust(id)} label="From customer (optional)" />}
          {kind === 'receipt' && <Text size="xs" c="dimmed">A customer's payment clears his water bill first, then his deposit due; the rest is an advance. Without a customer it is other income.</Text>}
          {kind === 'expense' && <Select label="Category" data={(cats.data ?? []).map((c) => ({ value: c.code, label: c.name }))} value={cat} onChange={setCat} />}
          <TextInput label="Note" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
          <Actions><Button onClick={save} disabled={!amount}>Save</Button></Actions>
        </Stack>
      </Card>}
    </Page>
  );
}

/** Payments customers say they made in the app: confirm (posts it with the usual split) or not received (customer is told). */
function Notices({ can }: { can: boolean }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ['notices'], queryFn: () => api<any[]>('/payment-notices') });
  const done = () => { qc.invalidateQueries({ queryKey: ['notices'] }); qc.invalidateQueries({ queryKey: ['accounts'] }); };
  return (
    <Card>
      <Text fw={600} fz={15} mb="sm">Payment notices from customers</Text>
      <div className="cb-list">
        {data.map((n) => (
          <Group key={n.id} justify="space-between" wrap="wrap">
            <div><Text fw={600}>{custLabel(n.customer)}</Text><Text size="sm">{pkr(n.amount)} by {n.method === 'jazz' ? 'JazzCash' : 'bank transfer'} on {dateLabel(n.paidOn)}{n.reference ? ' · ' + n.reference : ''}</Text></div>
            {!can ? <Text size="sm" c="orange">Waiting for the accountant</Text> : <Actions>
              <Button onClick={() => confirmAction('Confirm this payment?', `${pkr(n.amount)} is posted to ${n.method === 'jazz' ? 'JazzCash' : 'bank'} for ${n.customer.name} (water bill first, then deposit).`, 'Confirm', async () => { try { await post(`/payment-notices/${n.id}/confirm`); ok('Payment posted.'); done(); } catch (e) { fail(e); } }, false)}>Received</Button>
              <Button color="red" variant="light" onClick={() => { let note = ''; confirmAction('Mark as not received?', <Stack><Text size="sm">The customer is told to check the details.</Text><TextInput label="Note" onChange={(e) => (note = e.currentTarget.value)} /></Stack>, 'Not received', async () => { try { await post(`/payment-notices/${n.id}/not-received`, { note }); ok('Customer told.'); done(); } catch (e) { fail(e); } }); }}>Not received</Button>
            </Actions>}
          </Group>))}
        {!data.length && <Empty>No payment notices waiting.</Empty>}
      </div>
    </Card>
  );
}
