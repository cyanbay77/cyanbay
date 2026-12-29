import { useState } from 'react';
import { Alert, Button, Group, Modal, NumberInput, SegmentedControl, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { custLabel, depositText, pkr, todayPk, waterText } from '../format';
import { Actions, fail, ok } from './ui';

/** Move balance between a customer's water bill and deposit (overall unchanged). Owner posts; admin's goes to the owner. */
export default function MoveBalance({ customer, existing, approving, onClose }: { customer: any; existing?: any; approving?: boolean; onClose: () => void }) {
  const { me } = useAuth();
  const owner = me!.role === 'OWNER';
  const [dir, setDir] = useState<string>(existing?.dir ?? 'dep2water');
  const [amount, setAmount] = useState<number>(existing?.amount ?? 0);
  const [reason, setReason] = useState<string>(existing?.reason ?? '');
  const [date, setDate] = useState(todayPk());
  const p = useQuery({ queryKey: ['move-preview', customer.id, dir, amount], queryFn: () => api('/balance-moves/preview', { query: { customerId: customer.id, dir, amount: amount || 0 } }) });
  const v = p.data;
  const save = async () => {
    try {
      if (existing) await post(`/balance-moves/${existing.id}/${approving ? 'approve' : 'change'}`, { amount, dir, reason });
      else await post('/balance-moves', { customerId: customer.id, dir, amount, reason, postingDate: owner ? date : undefined });
      ok(approving ? 'Approved and posted.' : owner ? 'Posted.' : 'Sent to the owner for approval.');
      onClose();
    } catch (e) { fail(e); }
  };
  const warn = v && [v.waterAfter > 0 && v.water <= 0 ? `The water bill will show ${pkr(v.waterAfter)} owed.` : '', v.depositAfter > 0 && v.deposit <= 0 ? `The deposit will show ${pkr(v.depositAfter)} due.` : ''].filter(Boolean).join(' ');
  return (
    <Modal opened onClose={onClose} title={approving ? 'Approve balance move' : existing ? 'Change balance move' : 'Move balance'} size="lg">
      <Stack>
        <Text fw={600}>{custLabel(customer)}</Text>
        {existing?.settlement ? <Text size="sm">Water settlement: deposit → water bill</Text> : <SegmentedControl value={dir} onChange={setDir} data={[{ value: 'dep2water', label: 'Deposit → Water bill' }, { value: 'water2dep', label: 'Water bill → Deposit' }]} />}
        <Group grow>
          <NumberInput label="Amount (PKR)" value={amount} min={1} onChange={(x) => setAmount(Number(x) || 0)} />
          {owner && !existing && <TextInput type="date" label="Posting date" value={date} onChange={(e) => setDate(e.currentTarget.value)} />}
        </Group>
        <TextInput label="Reason" value={reason} onChange={(e) => setReason(e.currentTarget.value)} placeholder="e.g. customer asked to use his refundable deposit for the bill" />
        {v && <Table withTableBorder><Table.Thead><Table.Tr><Table.Th /><Table.Th ta="right">Now</Table.Th><Table.Th ta="right">After</Table.Th></Table.Tr></Table.Thead><Table.Tbody>
          <Table.Tr><Table.Td>Water bill</Table.Td><Table.Td ta="right">{waterText(v.water)}</Table.Td><Table.Td ta="right" fw={700}>{waterText(v.waterAfter)}</Table.Td></Table.Tr>
          <Table.Tr><Table.Td>Deposit</Table.Td><Table.Td ta="right">{depositText(v.deposit)}</Table.Td><Table.Td ta="right" fw={700}>{depositText(v.depositAfter)}</Table.Td></Table.Tr>
          <Table.Tr><Table.Td fw={700}>Overall (unchanged)</Table.Td><Table.Td ta="right">{waterText(v.overall)}</Table.Td><Table.Td ta="right" fw={700}>{waterText(v.overall)}</Table.Td></Table.Tr>
        </Table.Tbody></Table>}
        {warn && amount > 0 && <Alert color="orange">{warn}</Alert>}
        <Text size="sm" c="dimmed">{owner ? 'Posted at once. You can change or cancel it until the day is closed. The customer sees one line in each statement.' : 'Sent to the owner for approval. Nothing changes for the customer until the owner approves.'}</Text>
        <Actions><Button variant="default" onClick={onClose}>Cancel</Button><Button color={approving ? 'green' : undefined} onClick={save}>{approving ? 'Approve and post' : owner ? 'Save and post' : existing ? 'Save changes' : 'Send to owner'}</Button></Actions>
      </Stack>
    </Modal>
  );
}
