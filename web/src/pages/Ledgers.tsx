import { useState } from 'react';
import { Button, Grid, Group, NavLink, ScrollArea, Table, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateLabel, pkr, signed, timeLabel } from '../format';
import { Card, Empty, Page, downloadCsv } from '../components/ui';

/** Every ledger the user may see (cash per person, JazzCash, bank, income, expenses), latest posting date first. */
export default function Ledgers() {
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/ledger/accounts') });
  const [code, setCode] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const sel = code ?? accounts.data?.[0]?.code ?? null;
  const L = useQuery({ queryKey: ['ledger', sel, from, to], queryFn: () => api(`/ledger/accounts/${encodeURIComponent(sel!)}`, { query: { from, to } }), enabled: !!sel });
  return (
    <Page title="Ledgers">
      <Grid>
        <Grid.Col span={{ base: 12, md: 3 }}>
          <Card p="xs"><ScrollArea h={520}>{(accounts.data ?? []).map((a) => <NavLink key={a.code} label={a.name} description={pkr(a.balance) + (a.balance < 0 ? ' (credit)' : '')} active={a.code === sel} onClick={() => setCode(a.code)} />)}</ScrollArea></Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 9 }}>
          {L.data && <Card>
            <Group justify="space-between" mb="sm" wrap="wrap">
              <Text fw={700}>{L.data.account.name}</Text>
              <Group><TextInput type="date" value={from} onChange={(e) => setFrom(e.currentTarget.value)} /><TextInput type="date" value={to} onChange={(e) => setTo(e.currentTarget.value)} />
                <Button variant="default" onClick={() => downloadCsv(L.data.account.code.replace(':', '-'), L.data.rows.map((r: any) => ({ posting_date: r.postingDate, created: r.createdAt, ref: r.ref, type: r.type, by: r.by, note: r.note ?? '', debit: r.debit, credit: r.credit, balance: r.balance })))}>Export CSV</Button></Group>
            </Group>
            <Text size="sm">Closing {signed(L.data.closing)} · Opening {signed(L.data.opening)}</Text>
            <ScrollArea><Table striped miw={700} mt="sm"><Table.Thead><Table.Tr><Table.Th>Posting date</Table.Th><Table.Th>Ref</Table.Th><Table.Th>Details</Table.Th><Table.Th ta="right">Debit</Table.Th><Table.Th ta="right">Credit</Table.Th><Table.Th ta="right">Balance</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{L.data.rows.map((r: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(r.postingDate)}</Table.Td><Table.Td>{r.ref}</Table.Td><Table.Td>{r.type}{r.note ? ' · ' + r.note : ''} <Text span size="xs" c="dimmed">({r.by}, {dateLabel(r.createdAt)} {timeLabel(r.createdAt)})</Text></Table.Td><Table.Td ta="right">{r.debit ? pkr(r.debit) : ''}</Table.Td><Table.Td ta="right">{r.credit ? pkr(r.credit) : ''}</Table.Td><Table.Td ta="right">{signed(r.balance)}</Table.Td></Table.Tr>)}</Table.Tbody></Table></ScrollArea>
            {!L.data.rows.length && <Empty>No entries in this period.</Empty>}
          </Card>}
        </Grid.Col>
      </Grid>
    </Page>
  );
}
