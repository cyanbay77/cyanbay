import { ReactNode, useState } from 'react';
import { Button, Group, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { addDays, pkr, todayPk } from '../format';
import { Actions, Card, Empty, Page, Stat, confirmAction, fail, ok } from '../components/ui';
import { custLabel, dateLabel } from '../format';
import CustomerPicker from '../components/CustomerPicker';
import { CashLedger } from './Ledgers';

const ACCOUNTS = [{ value: 'jazz', label: 'JazzCash' }, { value: 'bank', label: 'Bank' }];
const refreshMoney = (qc: ReturnType<typeof useQueryClient>) => ['accounts', 'ledger', 'dashboard', 'day-close'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

/** Accountant / owner: JazzCash and bank receipts, expenses and transfers to the owner. The admin only looks. */
export default function Bank() {
  const can = useAuth().me!.role !== 'ADMIN';
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/ledger/accounts') });
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'bank' ? 'bank' : 'jazz';
  const [from, setFrom] = useState(addDays(todayPk(), -29));
  const [to, setTo] = useState(todayPk());
  const bal = (c: string) => accounts.data?.find((a) => a.code === c)?.balance ?? 0;
  return (
    <Page title="JazzCash & bank">
      <SimpleGrid cols={{ base: 1, sm: 2 }}><Stat label="JazzCash" value={pkr(bal('jazz'))} link="Open ledger" to="/ledgers?code=jazz" /><Stat label="Bank" value={pkr(bal('bank'))} link="Open ledger" to="/ledgers?code=bank" /></SimpleGrid>
      <Notices can={can} />
      {can && <Card><BankEntry title="New transaction or expense" /></Card>}
      <Stack gap={12}>
        <Text fw={600} fz={15}>Statements</Text>
        <Tabs value={tab} onChange={(v) => setParams(v === 'bank' ? { tab: 'bank' } : {}, { replace: true })} keepMounted={false}>
          <Tabs.List>{ACCOUNTS.map((a) => <Tabs.Tab key={a.value} value={a.value}>{a.label}</Tabs.Tab>)}</Tabs.List>
          {ACCOUNTS.map((a) => <Tabs.Panel key={a.value} value={a.value} pt="md"><Stack><CashLedger statement code={a.value} range={{ from, to, setFrom, setTo }} /></Stack></Tabs.Panel>)}
        </Tabs>
      </Stack>
    </Page>
  );
}

/** A new JazzCash or bank entry. With `preset` (from the day close) the account is fixed and the amount and date are filled in. */
export function BankEntry({ title, preset, cancel, onSaved }: { title?: string; preset?: { account: string; diff: number; date: string }; cancel?: ReactNode; onSaved?: () => void }) {
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/expense-categories') });
  const [acc, setAcc] = useState(preset?.account ?? 'jazz');
  const [kind, setKind] = useState(preset && preset.diff < 0 ? 'expense' : 'receipt');
  const [amount, setAmount] = useState<number>(Math.abs(preset?.diff ?? 0));
  const [cust, setCust] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(preset?.date ?? todayPk());
  const save = () => confirmAction('Save this entry?', `${acc === 'jazz' ? 'JazzCash' : 'Bank'} · ${kind === 'receipt' ? 'money in' : kind === 'expense' ? 'expense' : 'transfer to the owner'} · ${pkr(amount)}`, 'Save', async () => {
    try {
      const r = await post('/bank-entries', { account: acc, kind, amount, customerId: kind === 'receipt' ? cust ?? undefined : undefined, category: kind === 'expense' ? cat : undefined, reference: ref || undefined, note: note || undefined, postingDate: date });
      ok(`${r.ref} saved.${r.split ? ` Water ${pkr(r.split.water)}, deposit ${pkr(r.split.deposit)}, advance ${pkr(r.split.advance)}.` : ''}`);
      setAmount(0); setRef(''); setNote(''); setCust(null);
      refreshMoney(qc);
      onSaved?.();
    } catch (e) { fail(e); }
  }, false);
  return (
    <Stack>
      {title && <Text fw={600} fz={15}>{title}</Text>}
      <Group wrap="wrap" gap={20}>
        {!preset && <SegmentedControl value={acc} onChange={setAcc} data={ACCOUNTS} />}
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
      <Actions>{cancel}<Button onClick={save} disabled={!amount}>Save</Button></Actions>
    </Stack>
  );
}

/** Payments customers say they made in the app: confirm (posts it with the usual split) or not received (customer is told). */
function Notices({ can }: { can: boolean }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ['notices'], queryFn: () => api<any[]>('/payment-notices') });
  const done = () => { qc.invalidateQueries({ queryKey: ['notices'] }); refreshMoney(qc); };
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
