import { useEffect, useState } from 'react';
import { Badge, Button, Checkbox, Group, NumberInput, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '../api';
import { useAuth } from '../auth';
import { custLabel, dateLabel, depositText, pkr, timeLabel, waterText } from '../format';
import { Actions, Card, Count, Empty, Page, confirmAction, fail, ok } from '../components/ui';
import CustomerPicker from '../components/CustomerPicker';
import MoveBalance from '../components/MoveBalance';
import { useProductCode } from '../components/codes';

export default function Approvals() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const owner = me!.role === 'OWNER';
  const pendingCust = useQuery({ queryKey: ['ap-cust'], queryFn: () => api('/customers', { query: { status: 'PENDING', take: 200 } }) });
  const returns = useQuery({ queryKey: ['ap-returns'], queryFn: () => api<any[]>('/bottle-returns') });
  const noqr = useQuery({ queryKey: ['ap-noqr'], queryFn: () => api<any[]>('/noqr') });
  const hos = useQuery({ queryKey: ['ap-ho'], queryFn: () => api<any[]>('/handovers', { query: { status: 'OPEN' } }) });
  const moves = useQuery({ queryKey: ['ap-moves'], queryFn: () => api<any[]>('/balance-moves/pending') });
  const comps = useQuery({ queryKey: ['ap-comp'], queryFn: () => api<any[]>('/complaints') });
  const deact = useQuery({ queryKey: ['ap-deact'], queryFn: () => api('/customers', { query: { status: 'DEACTIVATION_REQUESTED', take: 200 } }) });
  const refresh = () => { ['ap-cust', 'ap-returns', 'ap-noqr', 'ap-ho', 'ap-moves', 'ap-deact', 'ap-comp', 'ret-preview', 'dashboard', 'route'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); };
  const hoMine = (hos.data ?? []).filter((h) => h.canAccept);
  const tabs = [
    { v: 'cust', label: 'New customers', n: pendingCust.data?.total ?? 0 },
    { v: 'returns', label: 'Bottle returns', n: returns.data?.length ?? 0 },
    { v: 'noqr', label: 'No-QR sales', n: noqr.data?.length ?? 0 },
    { v: 'ho', label: 'Handovers', n: hoMine.length },
    { v: 'moves', label: 'Balance moves', n: moves.data?.length ?? 0 },
    { v: 'comp', label: 'Complaints', n: comps.data?.length ?? 0 },
    { v: 'deact', label: 'Deactivations', n: deact.data?.total ?? 0 },
  ];
  return (
    <Page title="Approvals">
      <Tabs defaultValue="cust" keepMounted={false}>
        <Tabs.List>{tabs.map((t) => <Tabs.Tab key={t.v} value={t.v} rightSection={t.n ? <Count>{t.n}</Count> : null}>{t.label}</Tabs.Tab>)}</Tabs.List>
        <Tabs.Panel value="cust" pt="md"><Stack>{(pendingCust.data?.rows ?? []).map((c: any) => <NewCustomer key={c.id} c={c} owner={owner} done={refresh} />)}{!pendingCust.data?.total && <Empty>No new customers waiting.</Empty>}</Stack></Tabs.Panel>
        <Tabs.Panel value="returns" pt="md"><Stack>
          <Text size="xs" c="dimmed">More empties than filled given, and rented bottles returned at a branch. Nothing changes for the customer until you save. The admin can't close the day while any return is waiting.</Text>
          {(returns.data ?? []).map((r) => <ReturnCard key={r.id} r={r} owner={owner} done={refresh} />)}{!returns.data?.length && <Empty>No bottle returns waiting.</Empty>}</Stack></Tabs.Panel>
        <Tabs.Panel value="noqr" pt="md"><Stack>{(noqr.data ?? []).map((n) => <NoQr key={n.id} n={n} done={refresh} />)}{!noqr.data?.length && <Empty>All no-QR sales are allocated.</Empty>}</Stack></Tabs.Panel>
        <Tabs.Panel value="ho" pt="md"><Stack>{hoMine.map((h) => <HandoverCard key={h.id} h={h} done={refresh} />)}{!hoMine.length && <Empty>No handovers waiting for you.</Empty>}</Stack></Tabs.Panel>
        <Tabs.Panel value="moves" pt="md"><Stack>
          <Text size="xs" c="dimmed">Moves between a customer's water bill and deposit asked for by the admin. The overall balance stays the same. Only the owner approves.</Text>
          {(moves.data ?? []).map((m) => <MoveCard key={m.id} m={m} owner={owner} done={refresh} />)}{!moves.data?.length && <Empty>No balance moves waiting.</Empty>}</Stack></Tabs.Panel>
        <Tabs.Panel value="comp" pt="md"><Stack>{(comps.data ?? []).map((c) => (
          <Card key={c.id}><Group justify="space-between" align="flex-start">
            <div><Text fw={600} fz={15}>{custLabel(c.customer)} · {dateLabel(c.createdAt)} {timeLabel(c.createdAt)}</Text><Text>{c.text}</Text></div>
            <Button ml="auto" variant="outline" onClick={() => { let reply = ''; confirmAction('Close this complaint?', <Stack><Text size="sm">The customer gets an alert.</Text><TextInput label="Reply (optional)" onChange={(e) => (reply = e.currentTarget.value)} /></Stack>, 'Close complaint', async () => { try { await post(`/complaints/${c.id}/close`, { reply }); ok('Complaint closed.'); refresh(); } catch (e) { fail(e); } }, false); }}>Close</Button>
          </Group></Card>))}{!comps.data?.length && <Empty>No open complaints.</Empty>}</Stack></Tabs.Panel>
        <Tabs.Panel value="deact" pt="md"><Stack>{(deact.data?.rows ?? []).map((c: any) => (
          <Card key={c.id}><Group justify="space-between">
            <div><Text fw={600} fz={15}>{custLabel(c)}</Text><Text size="sm">{waterText(c.balance)}</Text></div>
            {owner ? <Actions><Button variant="default" onClick={async () => { try { await post(`/customers/${c.id}/keep-active`); ok(c.name + ' stays active.'); refresh(); } catch (e) { fail(e); } }}>Keep active</Button>
              <Button color="red" onClick={() => confirmAction('Deactivate ' + c.name + '?', 'Deliveries stop. Payments and bottle returns are still allowed.', 'Deactivate', async () => { try { await post(`/customers/${c.id}/deactivate`, {}); ok(c.name + ' deactivated.'); refresh(); } catch (e) { fail(e); } })}>Deactivate</Button></Actions> : <Text size="xs" c="dimmed">Waiting for the owner</Text>}
          </Group></Card>))}{!deact.data?.total && <Empty>No deactivation requests.</Empty>}</Stack></Tabs.Panel>
      </Tabs>
    </Page>
  );
}

function NewCustomer({ c, owner, done }: { c: any; owner: boolean; done: () => void }) {
  const [open, setOpen] = useState(false);
  const code = useProductCode();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas'), enabled: open });
  const [area, setArea] = useState<string | null>(c.area?.id ?? null);
  const ap = useQuery({ queryKey: ['area-prices', area], queryFn: () => api(`/setup/areas/${area}/prices`), enabled: open && !!area });
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [limit, setLimit] = useState<number>(c.creditLimit ?? 5000);
  const [bottles, setBottles] = useState<number>(0);
  useEffect(() => { if (ap.data) setPrices(ap.data.prices); }, [ap.data]);
  return (
    <Card>
      <Group justify="space-between" align="center">
        <div><Text fw={600} fz={15}>{custLabel(c)}</Text><Text size="xs" c="dimmed">{c.address || 'No address'} · signed up {dateLabel(c.joinedOn)}</Text></div>
        {owner ? <Actions><Button color="green" onClick={() => setOpen(!open)}>Review and approve</Button>
          <Button color="red" onClick={() => { let why = ''; confirmAction('Reject ' + c.name + '?', <Stack><Text size="sm">The sign-up is refused and the customer can't sign in. You can send them back to approval later (Review again).</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reject', async () => { try { await post(`/customers/${c.id}/reject`, { reason: why }); ok(c.name + ' rejected.'); done(); } catch (e) { fail(e); } }); }}>Reject</Button></Actions>
          : <Text size="xs" c="dimmed">Waiting for the owner to set rates and approve</Text>}
      </Group>
      {open && (
        <Stack mt="md">
          <Select label="Service area" data={(areas.data ?? []).map((a) => ({ value: a.id, label: `${a.name} (${a.branchName})` }))} value={area} onChange={setArea} />
          <SimpleGrid cols={{ base: 2, sm: 5 }}>{Object.entries(prices).map(([k, v]) => <NumberInput key={k} label={k === 'DEP' ? 'Deposit / bottle' : code(k)} value={v} min={0} onChange={(x) => setPrices({ ...prices, [k]: Number(x) || 0 })} />)}</SimpleGrid>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <NumberInput label="Credit limit (PKR)" value={limit} min={0} onChange={(x) => setLimit(Number(x) || 0)} />
            <NumberInput label="19L bottles already with the customer" value={bottles} min={0} onChange={(x) => setBottles(Number(x) || 0)} />
          </SimpleGrid>
          <Actions><Button variant="default" onClick={() => setOpen(false)}>Cancel</Button><Button color="green" disabled={!area} onClick={async () => { try { await post(`/customers/${c.id}/approve`, { areaId: area, prices, creditLimit: limit, openingBottles: bottles }); ok(c.name + ' approved. Prices saved in his record.'); done(); } catch (e) { fail(e); } }}>Approve</Button></Actions>
        </Stack>
      )}
    </Card>
  );
}

function ReturnCard({ r, owner, done }: { r: any; owner: boolean; done: () => void }) {
  const [settle, setSettle] = useState(false);
  const [part, setPart] = useState<number | '' | null>(null); // null: the most that can be settled
  const [qty, setQty] = useState<number>(r.preview.qty);
  const [amount, setAmount] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const p = useQuery({ queryKey: ['ret-preview', r.id, qty, amount], queryFn: () => api(`/bottle-returns/${r.id}/preview`, { query: { qty, amount: amount === '' ? undefined : amount } }), placeholderData: (x: any) => x ?? r.preview });
  const v = p.data ?? r.preview;
  const limit: number = r.canSettle ? v.settle?.max ?? 0 : 0, on = settle && limit > 0, s = on ? Math.min(limit, Number(part ?? limit) || 0) : 0;
  const why = r.canSettle === undefined ? 'The server is running an older version. Rebuild and restart the API.' : !r.canSettle ? 'Only the owner settles the water bill of a Master branch customer.' : limit ? `Pay up to ${pkr(limit)} of the water bill from the refundable deposit.`
    : v.settle?.held && v.water > 0 && v.after.due < 0 ? `${pkr(v.settle.held)} is already waiting for the owner's approval.` : v.water <= 0 ? 'The customer owes nothing on the water bill.' : 'No deposit becomes refundable with this return.';
  const rows: [string, string, string][] = [
    ['Water bill', waterText(v.water), waterText(v.water - s)],
    ['19L bottles with customer', String(v.now.bottles), String(v.after.bottles)],
    ['Deposit needed', pkr(v.now.needed), pkr(v.after.needed)],
    ['Deposit paid', pkr(v.now.paid), pkr(v.after.paid - s)],
    ['Deposit balance', depositText(v.now.due), depositText(v.after.due + s)],
  ];
  const decide = (q: number) => post(`/bottle-returns/${r.id}/decide`, { qty: q, depositAmount: amount === '' ? undefined : amount, reason: reason || undefined, settleAmount: q && s ? s : undefined }).then((d) => { ok(q ? `${r.customer.name}: ${q} × 19L accepted, deposit ${pkr(amount === '' ? v.carries : amount)} posted.${d.settlement ? d.settlement.status === 'POSTED' ? ` ${pkr(d.settlement.amount)} of the water bill settled.` : ` Water settlement of ${pkr(d.settlement.amount)} sent to the owner.` : ''}` : 'Return not accepted.'); done(); }).catch(fail);
  const approve = () => {
    const less = qty < r.bottles;
    if (s) confirmAction(less ? `Accept only ${qty} of ${r.bottles} and settle?` : 'Approve and settle the water bill?', `${r.customer.name}: ${less ? 'the rest will not be credited. ' : ''}${pkr(s)} of the deposit pays the water bill${owner ? '.' : ' once the owner approves it.'}`, 'Approve', () => decide(qty), false);
    else if (less) confirmAction(`Accept only ${qty} of ${r.bottles}?`, `${r.customer.name}: the rest will not be credited.`, 'Save', () => decide(qty), false);
    else decide(qty);
  };
  return (
    <Card>
      <Group justify="space-between"><Text fw={600} fz={15}>{custLabel(r.customer)}</Text><Badge color="orange" variant="light">{r.kind === 'return' ? 'Rented bottles returned at branch' : 'More empties than filled given'}</Badge></Group>
      <Text size="xs" c="dimmed">{dateLabel(r.date)} · {r.bottles} × 19L back{r.note ? ' · ' + r.note : ''}</Text>
      <Table mt="sm" withTableBorder><Table.Thead><Table.Tr><Table.Th>Customer balances</Table.Th><Table.Th ta="right">Now</Table.Th><Table.Th ta="right">After saving</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>{rows.map((x) => <Table.Tr key={x[0]}><Table.Td>{x[0]}</Table.Td><Table.Td ta="right">{x[1]}</Table.Td><Table.Td ta="right" fw={x[1] !== x[2] ? 700 : 400}>{x[2]}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
      <Group mt="sm" align="flex-end" wrap="wrap">
        <NumberInput label={`Bottles to accept (max ${r.preview.maxAcceptable})`} value={qty} min={0} max={r.preview.maxAcceptable} onChange={(x) => setQty(Number(x) || 0)} w={170} />
        <NumberInput label="Deposit to post (PKR)" placeholder={String(v.carries)} value={amount} min={0} onChange={(x) => setAmount(x === '' ? '' : Number(x))} w={170} />
        <TextInput label="Reason (if you change bottles or amount)" value={reason} onChange={(e) => setReason(e.currentTarget.value)} style={{ flex: 1, minWidth: 200 }} />
      </Group>
      <Text size="xs" c="dimmed" mt={4}>Those bottles carry {pkr(v.carries)} (newest rate first).{r.preview.maxAcceptable < r.bottles ? ` Only ${r.preview.maxAcceptable} bottles are with the customer, so at most ${r.preview.maxAcceptable} can be accepted.` : ''}</Text>
      <div className="cb-soft" style={{ marginTop: 12, padding: 12 }}>
        <Group justify="space-between" align="center" wrap="wrap">
          <Checkbox label="Water settlement" description={why} checked={on} disabled={!limit} onChange={(e) => { setSettle(e.currentTarget.checked); setPart(null); }} />
          {on && <NumberInput label="Amount to settle (PKR)" w={190} min={0} max={limit} clampBehavior="strict" allowDecimal={false} thousandSeparator="," value={part ?? limit} onChange={(x) => setPart(x === '' ? '' : Math.min(limit, Number(x) || 0))} />}
        </Group>
        {on && !owner && <Text size="xs" c="orange.8" mt={6}>The return is approved now. The settlement waits for the owner's approval.</Text>}
      </div>
      <Actions mt="sm">
        <Button color="green" disabled={on && (!s || p.isPlaceholderData)} onClick={approve}>Approve and post</Button>
        <Button color="red" onClick={() => confirmAction('Reject this bottle return?', `${r.customer.name}: none of the ${r.bottles} bottles will be credited. Reason: ${reason || '(write one above)'}`, 'Reject', () => decide(0))}>Reject</Button>
      </Actions>
    </Card>
  );
}

function NoQr({ n, done }: { n: any; done: () => void }) {
  const [cust, setCust] = useState<string | null>(null);
  const code = useProductCode();
  const [sel, setSel] = useState<any>(null);
  return (
    <Card>
      <Text fw={600} fz={15}>{n.ref} · {(n.items || []).map((i: any) => `${i.qty} × ${code(i.productId)}`).join(', ') || 'Cash only, no bottles'} · cash {pkr(n.cash)}</Text>
      <Text size="xs" c="dimmed">{n.by} · {dateLabel(n.date)} {timeLabel(n.createdAt)} · given: {[n.given?.name, n.given?.phone].filter(Boolean).join(' · ') || 'no name or mobile'}{n.pin ? ` · pin ${n.pin.lat.toFixed(5)}, ${n.pin.lng.toFixed(5)}` : ''}</Text>
      <Group mt="sm" align="flex-end">
        <div style={{ flex: 1, minWidth: 260 }}><CustomerPicker value={cust} onChange={(id, c) => { setCust(id); setSel(c); }} label="Allocate to" /></div>
        <Button ml="auto" disabled={!cust} onClick={async () => { try { await post(`/noqr/${n.id}/allocate`, { customerId: cust }); ok(`${n.ref} allocated to ${sel?.name}.`); done(); } catch (e) { fail(e); } }}>Save</Button>
      </Group>
    </Card>
  );
}

function HandoverCard({ h, done }: { h: any; done: () => void }) {
  return (
    <Card><Group justify="space-between">
      <div><Text fw={600} fz={15}>{h.ref} · {h.what} from {h.from}</Text><Text size="xs" c="dimmed">to {h.to} · sent {dateLabel(h.createdAt)} {timeLabel(h.createdAt)}{h.note ? ' · ' + h.note : ''}</Text>
        <Badge color={h.ageHours >= 24 ? 'red' : 'orange'} variant="light">{h.ageHours >= 24 ? `Overdue · waiting ${Math.floor(h.ageHours)} h` : `Waiting ${h.ageHours} h`}</Badge></div>
      <Actions><Button onClick={async () => { try { await post(`/handovers/${h.id}/accept`); ok(h.ref + ' accepted.'); done(); } catch (e) { fail(e); } }}>Accept</Button>
        <Button color="red" onClick={() => { let why = ''; confirmAction('Reject ' + h.ref + '?', <Stack><Text size="sm">It stays with {h.from}.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reject', async () => { try { await post(`/handovers/${h.id}/reject`, { reason: why }); ok(h.ref + ' rejected.'); done(); } catch (e) { fail(e); } }); }}>Reject</Button></Actions>
    </Group></Card>
  );
}

function MoveCard({ m, owner, done }: { m: any; owner: boolean; done: () => void }) {
  const [review, setReview] = useState(false);
  const p = m.preview;
  return (
    <Card>
      <Text fw={600} fz={15}>{custLabel(m.customer)}</Text>
      <Text fw={600}>{pkr(m.amount)} {m.dir === 'dep2water' ? 'from deposit to water bill' : 'from water bill to deposit'}</Text>
      <Text size="xs" c="dimmed">Requested by {m.requestedBy} · {dateLabel(m.createdAt)} {timeLabel(m.createdAt)} · {m.reason}</Text>
      <Text size="sm">Water bill {waterText(p.water)} → {waterText(p.waterAfter)} · Deposit {depositText(p.deposit)} → {depositText(p.depositAfter)} · overall unchanged</Text>
      <Actions mt="sm">
        {owner ? <>
          <Button color="green" onClick={() => setReview(true)}>Review and approve</Button>
          <Button color="red" onClick={() => { let why = ''; confirmAction('Reject this balance move?', <Stack><Text size="sm">Nothing is posted.</Text><TextInput label="Reason (the admin sees it)" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Reject', async () => { try { await post(`/balance-moves/${m.id}/reject`, { reason: why }); ok('Balance move rejected.'); done(); } catch (e) { fail(e); } }); }}>Reject</Button>
        </> : <>
          <Text size="xs" fw={600} c="orange.8" mr="auto">Waiting for the owner</Text>
          {m.mine && <><Button variant="outline" onClick={() => setReview(true)}>Change</Button>
          <Button color="red" variant="outline" onClick={() => confirmAction('Withdraw this request?', 'Nothing was posted.', 'Withdraw', async () => { try { await post(`/balance-moves/${m.id}/cancel`, { reason: 'Withdrawn' }); ok('Request withdrawn.'); done(); } catch (e) { fail(e); } })}>Withdraw</Button></>}
        </>}
      </Actions>
      {review && <MoveBalance customer={m.customer} existing={m} approving={owner} onClose={() => { setReview(false); done(); }} />}
    </Card>
  );
}
