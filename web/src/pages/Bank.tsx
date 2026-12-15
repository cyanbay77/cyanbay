import { useState } from 'react';
import { Button, Group, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { pkr, todayPk } from '../format';
import { Card, Page, Stat, confirmAction, fail, ok } from '../components/ui';
import CustomerPicker from '../components/CustomerPicker';

/** Accountant / owner: JazzCash and bank receipts, expenses and transfers to the owner. */
export default function Bank() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/ledger/accounts') });
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/expense-categories') });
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
      <SimpleGrid cols={{ base: 1, sm: 2 }}><Stat label="JazzCash" value={pkr(bal('jazz'))} /><Stat label="Bank" value={pkr(bal('bank'))} /></SimpleGrid>
      <Card>
        <Stack>
          <Group wrap="wrap">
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
          <Group><Button onClick={save} disabled={!amount}>Save</Button></Group>
        </Stack>
      </Card>
    </Page>
  );
}
