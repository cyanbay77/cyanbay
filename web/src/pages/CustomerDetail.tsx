import { useState } from 'react';
import { Button, Group, NumberInput, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput, Modal } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import { api, patch, post } from '../api';
import { useAuth } from '../auth';
import { dateLabel, depositText, pkr, signed, timeLabel, todayPk, waterText } from '../format';
import { Card, Empty, Page, Stat, StatusBadge, confirmAction, downloadCsv, fail, ok } from '../components/ui';
import TemporaryPassword, { TempPassword } from '../components/TemporaryPassword';
import MoveBalance from '../components/MoveBalance';
import { STATUS, salesOptions } from './Customers';

export default function CustomerDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const { me } = useAuth();
  const owner = me!.role === 'OWNER';
  const c = useQuery({ queryKey: ['customer', id], queryFn: () => api(`/customers/${id}`) });
  const st = useQuery({ queryKey: ['stmt', id], queryFn: () => api(`/customers/${id}/statement`) });
  const bt = useQuery({ queryKey: ['bottles', id], queryFn: () => api(`/customers/${id}/bottles`) });
  const pr = useQuery({ queryKey: ['cprices', id], queryFn: () => api(`/customers/${id}/prices`) });
  const off = useQuery({ queryKey: ['cdisc', id], queryFn: () => api(`/customers/${id}/discounts`), enabled: me!.role !== 'ACCOUNTANT' });
  const pts = useQuery({ queryKey: ['cpoints', id], queryFn: () => api(`/customers/${id}/points`) });
  const [moving, setMoving] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [discounting, setDiscounting] = useState(false);
  const [limits, setLimits] = useState(false);
  const [details, setDetails] = useState(false);
  const [temp, setTemp] = useState<TempPassword | null>(null);
  const refresh = () => ['customer', 'stmt', 'bottles', 'cprices', 'cdisc', 'cpoints'].forEach((k) => qc.invalidateQueries({ queryKey: [k, id] }));
  if (!c.data) return null;
  const x = c.data, s = STATUS[x.status];
  const dep = bt.data;
  const act = (path: string, msg: string, body: object = {}) => post(`/customers/${id}/${path}`, body).then(() => { ok(msg); refresh(); }).catch(fail);
  const signIn = x.signIn?.state;
  const newPassword = () => confirmAction(signIn === 'none' ? 'Create a temporary password?' : 'Reset the password?', `${x.name} gets a temporary password from you and chooses their own at the next sign-in.${signIn === 'none' ? '' : ' The password used now stops working.'}`, signIn === 'none' ? 'Create password' : 'Reset password', async () => {
    try { const t = await post(`/customers/${id}/temporary-password`); setTemp({ ...t, name: x.name, phone: x.phone }); refresh(); } catch (e) { fail(e); }
  }, signIn !== 'none');
  return (
    <Page title={`${x.name} · ${x.number}`} actions={<Group>
      {(owner || me!.role === 'ADMIN') && <Button onClick={() => setMoving(true)}>Move balance</Button>}
      {owner && <Button variant="default" onClick={() => setDetails(true)}>Edit details</Button>}
      {owner && <Button variant="default" onClick={() => setPricing(true)}>Change prices</Button>}
      {owner && <Button variant="default" onClick={() => setLimits(true)}>Change limits</Button>}
      {owner && x.status !== 'REJECTED' && <Button variant="default" onClick={newPassword}>{signIn === 'none' ? 'Create password' : 'Reset password'}</Button>}
      {x.status === 'ACTIVE' && me!.role === 'ADMIN' && <Button color="red" variant="light" onClick={() => { let why = ''; confirmAction('Request deactivation?', <Stack><Text size="sm">The owner approves it in Approvals.</Text><TextInput label="Reason" onChange={(e) => (why = e.currentTarget.value)} /></Stack>, 'Send request', () => act('request-deactivation', 'Deactivation requested.', { reason: why })); }}>Request deactivation</Button>}
      {owner && ['ACTIVE', 'DEACTIVATION_REQUESTED'].includes(x.status) && <Button color="red" variant="light" onClick={() => confirmAction('Deactivate ' + x.name + '?', 'Deliveries stop. Payments and bottle returns are still allowed.', 'Deactivate', () => act('deactivate', x.name + ' deactivated.'))}>Deactivate</Button>}
      {owner && x.status === 'DEACTIVATED' && <Button variant="default" onClick={() => act('reactivate', x.name + ' is active again.')}>Reactivate</Button>}
      {owner && x.status === 'REJECTED' && <Button variant="default" onClick={() => act('review-again', x.name + ' is waiting for approval again.')}>Review again</Button>}
    </Group>}>
      <Group><StatusBadge color={s[1]}>{s[0]}</StatusBadge><Text c="dimmed">{x.phone} · {x.address || 'No address'} · {x.area?.name ?? 'Area not set'}{x.idn ? ' · IDN ' + x.idn : ''} · registered {dateLabel(x.joinedOn)}{x.salesPerson ? ' · sales person ' + x.salesPerson.name : ''}{signIn === 'temporary' ? (new Date(x.signIn.temporaryUntil) < new Date() ? ' · temporary password expired' : ' · temporary password until ' + dateLabel(x.signIn.temporaryUntil)) : signIn === 'none' ? ' · no app password yet' : ''}</Text></Group>
      {temp && <TemporaryPassword t={temp} onClose={() => setTemp(null)} />}
      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
        <Stat label="Water bill" value={waterText(x.waterBalance)} color={x.waterBalance > 0 ? 'red' : 'green'} sub={`Credit limit ${pkr(x.creditLimit)} · up to ${pkr(x.overpayLimit)} extra at the branch`} />
        <Stat label="19L bottles with customer" value={dep?.bottles ?? '…'} />
        <Stat label="Deposit needed" value={dep ? pkr(dep.needed) : '…'} sub={dep ? 'Paid ' + pkr(dep.paid) : ''} />
        <Stat label="Deposit balance" value={dep ? depositText(dep.due) : '…'} color={dep?.due > 0 ? 'red' : 'green'} />
      </SimpleGrid>
      <Tabs value={params.get('tab') ?? 'water'} onChange={(v) => setParams(v ? { tab: v } : {}, { replace: true })}>
        <Tabs.List><Tabs.Tab value="water">Water statement</Tabs.Tab><Tabs.Tab value="bottles">Bottles</Tabs.Tab><Tabs.Tab value="deposit">Deposit</Tabs.Tab><Tabs.Tab value="prices">Prices</Tabs.Tab><Tabs.Tab value="discounts">Branch discount</Tabs.Tab><Tabs.Tab value="points">Points</Tabs.Tab><Tabs.Tab value="log">Status history</Tabs.Tab></Tabs.List>
        <Tabs.Panel value="water" pt="md">
          {st.data && <Card>
            <Group justify="space-between" mb="xs"><Text fw={600}>Closing balance {waterText(st.data.closing)}</Text><Button size="xs" variant="default" onClick={() => downloadCsv(x.number + '-water', st.data.rows.map((r: any) => ({ date: r.postingDate, ref: r.ref, type: r.type, note: r.note ?? '', debit: r.debit, credit: r.credit, balance: r.balance })))}>Export CSV</Button></Group>
            <Table striped><Table.Thead><Table.Tr><Table.Th>Date</Table.Th><Table.Th>Ref</Table.Th><Table.Th>Details</Table.Th><Table.Th ta="right">Charged</Table.Th><Table.Th ta="right">Paid / credit</Table.Th><Table.Th ta="right">Balance</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{st.data.rows.map((r: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(r.postingDate)}</Table.Td><Table.Td>{r.ref}</Table.Td><Table.Td>{r.type} · {r.note} <Text span size="xs" c="dimmed">({r.by}, {timeLabel(r.createdAt)})</Text></Table.Td><Table.Td ta="right">{r.debit ? pkr(r.debit) : ''}</Table.Td><Table.Td ta="right">{r.credit ? pkr(r.credit) : ''}</Table.Td><Table.Td ta="right">{signed(r.balance)}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
            {!st.data.rows.length && <Empty>No entries yet.</Empty>}
          </Card>}
        </Tabs.Panel>
        <Tabs.Panel value="bottles" pt="md">
          <Card><Text size="sm" c="dimmed" mb="xs">Every bottle entry, newest first. Lines with 0 are full-for-empty swaps (the customer app hides them).</Text>
            <Table striped><Table.Thead><Table.Tr><Table.Th>Date</Table.Th><Table.Th>What</Table.Th><Table.Th>Status</Table.Th><Table.Th ta="right">Change</Table.Th><Table.Th ta="right">With customer</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{(dep?.rows ?? []).filter((r: any) => r.kind !== 'deposit-money').map((r: any, i: number) => <Table.Tr key={i} c={r.bottlesChange ? undefined : 'dimmed'}><Table.Td>{dateLabel(r.date)}</Table.Td><Table.Td>{r.kind}{r.note ? ' · ' + r.note : ''}</Table.Td><Table.Td>{r.status === 'PENDING' ? <StatusBadge color="orange">Waiting for approval ({Math.abs(r.recordedQty)})</StatusBadge> : r.status === 'REJECTED' ? <StatusBadge color="gray">Not accepted</StatusBadge> : ''}</Table.Td><Table.Td ta="right" fw={700} c={r.bottlesChange > 0 ? 'red' : r.bottlesChange < 0 ? 'green' : 'dimmed'}>{r.bottlesChange > 0 ? '+' : ''}{r.bottlesChange}</Table.Td><Table.Td ta="right">{r.bottles}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
          </Card>
        </Tabs.Panel>
        <Tabs.Panel value="deposit" pt="md">
          <Card><Text size="sm" c="dimmed" mb="xs">Entries that changed the deposit needed or moved deposit money, newest first.</Text>
            <Table striped><Table.Thead><Table.Tr><Table.Th>Date</Table.Th><Table.Th>What</Table.Th><Table.Th ta="right">Needed +/−</Table.Th><Table.Th ta="right">Paid / refunded</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{(dep?.rows ?? []).filter((r: any) => r.depositNeededChange || r.depositPaidChange).map((r: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(r.date)}</Table.Td><Table.Td>{r.kind === 'deposit-money' ? `${r.ref} · ${r.type === 'balMove' ? 'Balance move' : r.type}` : `${Math.abs(r.bottlesChange)} bottle${Math.abs(r.bottlesChange) === 1 ? '' : 's'} ${r.bottlesChange > 0 ? 'more with customer' : 'back'}`}</Table.Td><Table.Td ta="right">{r.depositNeededChange ? (r.depositNeededChange > 0 ? '+' : '−') + pkr(r.depositNeededChange).slice(4) : '—'}</Table.Td><Table.Td ta="right">{r.depositPaidChange ? (r.depositPaidChange > 0 ? 'Paid ' : 'Refunded/moved ') + pkr(r.depositPaidChange) : '—'}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
          </Card>
        </Tabs.Panel>
        <Tabs.Panel value="prices" pt="md">
          <Card><Text fw={600} mb="xs">Current prices</Text>
            <Group>{Object.entries(pr.data?.current ?? {}).map(([k, v]: any) => <StatusBadge key={k} color="teal">{k}: {pkr(v)}</StatusBadge>)}</Group>
            <Table mt="md"><Table.Thead><Table.Tr><Table.Th>Effective from</Table.Th><Table.Th>Product</Table.Th><Table.Th ta="right">Price</Table.Th><Table.Th>Reason</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{(pr.data?.history ?? []).map((h: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(h.effectiveFrom)}</Table.Td><Table.Td>{h.productId}</Table.Td><Table.Td ta="right">{pkr(h.price)}</Table.Td><Table.Td>{h.reason}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
          </Card>
        </Tabs.Panel>
        <Tabs.Panel value="discounts" pt="md">
          <Card><Group justify="space-between" mb="xs"><Text fw={600}>Off the branch's counter price, per refill</Text>{owner && <Button size="xs" variant="default" onClick={() => setDiscounting(true)}>Change discount</Button>}</Group>
            {Object.values(off.data?.current ?? {}).some(Boolean) ? <Group>{Object.entries(off.data.current).filter(([, v]) => v).map(([k, v]: any) => <StatusBadge key={k} color="teal">{k}: {pkr(v)} off</StatusBadge>)}</Group> : <Text size="sm" c="dimmed">No discount. He pays the counter price at the branch.</Text>}
            {!!off.data?.history.length && <Table mt="md"><Table.Thead><Table.Tr><Table.Th>Effective from</Table.Th><Table.Th>Product</Table.Th><Table.Th ta="right">Discount</Table.Th></Table.Tr></Table.Thead><Table.Tbody>{off.data.history.map((h: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(h.effectiveFrom)}</Table.Td><Table.Td>{h.productId}</Table.Td><Table.Td ta="right">{pkr(h.price)}</Table.Td></Table.Tr>)}</Table.Tbody></Table>}
          </Card>
        </Tabs.Panel>
        <Tabs.Panel value="points" pt="md"><Card>
          <Group justify="space-between"><Text fw={600}>{pts.data?.available ?? 0} points available{pts.data?.expiringSoon ? ` · ${pts.data.expiringSoon} expire on ${dateLabel(pts.data.expiringOn)}` : ''}</Text>
            {owner && <Button size="xs" variant="default" onClick={() => { let n = 0, note = ''; confirmAction('Adjust points', <Stack><NumberInput label="Points (+ to add, − to remove)" onChange={(v) => (n = Number(v) || 0)} /><TextInput label="Note (the customer sees it)" onChange={(e) => (note = e.currentTarget.value)} /></Stack>, 'Save', async () => { try { await post(`/customers/${id}/points`, { pts: n, note }); ok('Points saved.'); refresh(); } catch (e) { fail(e); } }, false); }}>Adjust points</Button>}</Group>
          <Table mt="sm"><Table.Tbody>{(pts.data?.lines ?? []).map((l: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(l.date)}</Table.Td><Table.Td>{l.kind}{l.note ? ' · ' + l.note : ''}</Table.Td><Table.Td ta="right" c={l.pts > 0 ? 'green' : 'red'}>{l.pts > 0 ? '+' : ''}{l.pts}</Table.Td><Table.Td ta="right">{l.balance}</Table.Td></Table.Tr>)}</Table.Tbody></Table>
        </Card></Tabs.Panel>
        <Tabs.Panel value="log" pt="md"><Card><Table><Table.Tbody>{(x.statusLog ?? []).map((l: any, i: number) => <Table.Tr key={i}><Table.Td>{dateLabel(l.at)} {timeLabel(l.at)}</Table.Td><Table.Td>{l.to}</Table.Td><Table.Td>{l.by}</Table.Td><Table.Td>{l.reason}</Table.Td></Table.Tr>)}</Table.Tbody></Table></Card></Tabs.Panel>
      </Tabs>
      {moving && <MoveBalance customer={x} onClose={() => { setMoving(false); refresh(); }} />}
      {pricing && <PriceChange id={id!} current={pr.data?.current ?? {}} onClose={() => { setPricing(false); refresh(); }} />}
      {discounting && <PriceChange id={id!} discount current={{ R19: 0, R13: 0, OPEN: 0, ...(off.data?.current ?? {}) }} onClose={() => { setDiscounting(false); refresh(); }} />}
      {details && <Details x={x} onClose={() => { setDetails(false); refresh(); }} />}
      {limits && <Limits x={x} onClose={() => { setLimits(false); refresh(); }} />}
    </Page>
  );
}

function Details({ x, onClose }: { x: any; onClose: () => void }) {
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const people = useQuery({ queryKey: ['sales-people'], queryFn: () => api<any[]>('/setup/sales-people') });
  const [f, setF] = useState({ name: x.name, address: x.address ?? '', idn: x.idn ?? '', areaId: x.area?.id ?? null, salesPersonId: x.salesPerson?.id ?? null });
  return (
    <Modal opened onClose={onClose} title="Edit details"><Stack>
      <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
      <TextInput label="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.currentTarget.value })} />
      <TextInput label="IDN" value={f.idn} onChange={(e) => setF({ ...f, idn: e.currentTarget.value })} />
      <Select label="Service area" description="Prices stay as they are." allowDeselect={false} value={f.areaId} onChange={(v) => setF({ ...f, areaId: v })} data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      <Select label="Sales person" placeholder="Not set" clearable value={f.salesPersonId} onChange={(v) => setF({ ...f, salesPersonId: v })} data={salesOptions(people.data ?? [], f.salesPersonId)} />
      <Group><Button onClick={async () => { try { await patch('/customers/' + x.id, { ...f, areaId: f.areaId ?? undefined }); ok('Saved.'); onClose(); } catch (e) { fail(e); } }}>Save</Button><Button variant="default" onClick={onClose}>Cancel</Button></Group>
    </Stack></Modal>
  );
}

/** Credit limit: no sale above it. Extra at the branch: how much over the bill the counter may take. */
function Limits({ x, onClose }: { x: any; onClose: () => void }) {
  const [credit, setCredit] = useState<number>(x.creditLimit);
  const [extra, setExtra] = useState<number>(x.overpayLimit);
  return (
    <Modal opened onClose={onClose} title="Change this customer's limits"><Stack>
      <NumberInput label="Credit limit (PKR)" description="No branch sale while he owes more than this." min={0} value={credit} onChange={(v) => setCredit(Number(v) || 0)} />
      <NumberInput label="Extra cash the branch may take (PKR)" description="Over and above the bill. It is kept as his advance." min={0} value={extra} onChange={(v) => setExtra(Number(v) || 0)} />
      <Group><Button onClick={async () => { try { await patch('/customers/' + x.id, { creditLimit: credit, overpayLimit: extra }); ok('Limits saved.'); onClose(); } catch (e) { fail(e); } }}>Save</Button><Button variant="default" onClick={onClose}>Cancel</Button></Group>
    </Stack></Modal>
  );
}

function PriceChange({ id, current, onClose, discount = false }: { id: string; current: Record<string, number>; onClose: () => void; discount?: boolean }) {
  const [prices, setPrices] = useState<Record<string, number>>(current);
  const [from, setFrom] = useState(todayPk());
  const [reason, setReason] = useState('');
  return (
    <Modal opened onClose={onClose} title={discount ? "Change this customer's branch discount" : "Change this customer's prices"} size="lg">
      <Stack>
        <SimpleGrid cols={{ base: 2, sm: 3 }}>{Object.entries(prices).map(([k, v]) => <NumberInput key={k} label={discount ? k + ', PKR off' : k === 'DEP' ? 'Deposit / bottle' : k} value={v} min={0} onChange={(n) => setPrices({ ...prices, [k]: Number(n) || 0 })} />)}</SimpleGrid>
        <Group grow><TextInput type="date" label="Effective from" value={from} onChange={(e) => setFrom(e.currentTarget.value)} /><TextInput label="Reason" value={reason} onChange={(e) => setReason(e.currentTarget.value)} /></Group>
        <Text size="xs" c="dimmed">{discount ? "Taken off the branch's counter price when he refills there. Deliveries keep his own prices." : 'Bottles already with the customer keep the deposit rate of the day they went out.'}</Text>
        <Group><Button onClick={async () => { const changed = Object.fromEntries(Object.entries(prices).filter(([k, v]) => current[k] !== v)); if (!Object.keys(changed).length) return onClose(); try { await post(`/customers/${id}/${discount ? 'discounts' : 'prices'}`, { effectiveFrom: from, prices: changed, reason }); ok(discount ? 'Discount saved.' : 'Prices saved.'); onClose(); } catch (e) { fail(e); } }}>Save</Button><Button variant="default" onClick={onClose}>Cancel</Button></Group>
      </Stack>
    </Modal>
  );
}
