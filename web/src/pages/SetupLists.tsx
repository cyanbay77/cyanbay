import { useState } from 'react';
import { Alert, Button, Checkbox, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, del, patch, post, put } from '../api';
import { dateLabel, num, pkr, timeLabel, todayPk } from '../format';
import { Actions, Card, Empty, R, Stat, StatusBadge, Th, confirmAction, fail, ok } from '../components/ui';
import { CodeField, codeReady, useCanEdit, useProducts } from '../components/codes';

const OnOff = ({ on }: { on: boolean }) => (on ? <StatusBadge color="green">On</StatusBadge> : <StatusBadge color="gray">Off</StatusBadge>);

// ------------------------------------------------------------------ products

/** Products the app itself uses: they can be renamed or switched off, not deleted. */
const BUILT_IN = ['R19', 'R13', 'OPEN', 'OFF', 'DEP', 'B19', 'B13', 'CAP'];
const KIND: Record<string, string> = { BOTTLE: 'Refill', OPEN_WATER: 'Open water', GOODS: 'Item sold', SERVICE: 'Charge', DEPOSIT: 'Deposit', STORE: 'Store item' };
const KINDS = ['BOTTLE', 'OPEN_WATER', 'GOODS', 'SERVICE'];

export function Products() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const { data = [] } = useProducts();
  const [edit, setEdit] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['products'] });
  const save = async () => {
    const { isNew, id, code, kind, name, trackStock, active } = edit, water = kind === 'BOTTLE' || kind === 'OPEN_WATER', litres = water && edit.litres !== '' ? Number(edit.litres) : null;
    const body = { name, kind, active, ...(water ? { litres } : {}), ...(kind === 'GOODS' ? { trackStock, countAtClose: trackStock } : {}) };
    setSaving(true);
    try {
      if (isNew) { const p = await post('/setup/products', { ...body, code: code ?? undefined, sortOrder: Math.max(0, ...data.map((p) => p.sortOrder)) + 1 }); ok(`Added as ${p.code}.`); }
      else { await patch('/setup/products/' + id, { ...body, code }); ok('Saved.'); }
      setEdit(null); refresh(); qc.invalidateQueries({ queryKey: ['stock'] });
    } catch (e) { fail(e); }
    setSaving(false);
  };
  return (
    <Stack>
      <Group justify="space-between"><Text size="sm" c="dimmed">What you sell and charge for. Each product's price is in Service areas & prices.</Text>{can && <Button ml="auto" onClick={() => setEdit({ isNew: true, code: null, name: '', kind: 'BOTTLE', litres: '', trackStock: false, active: true })}>Add product</Button>}</Group>
      <Card flush><Table><Table.Thead><Table.Tr><Th>Code</Th><Th>Name</Th><Th>Kind</Th><Th right>Litres</Th><Th>Stock counted</Th><Th>Status</Th>{can && <Th />}</Table.Tr></Table.Thead><Table.Tbody>
        {data.map((p) => <Table.Tr key={p.id}><Table.Td>{p.code}{BUILT_IN.includes(p.id) && <Text size="xs" c="dimmed">Built in</Text>}</Table.Td><Table.Td>{p.name}</Table.Td><Table.Td>{KIND[p.kind]}</Table.Td><R>{p.litres == null ? '–' : Number(p.litres)}</R><Table.Td>{p.kind === 'GOODS' ? (p.trackStock ? 'Yes' : 'No') : '–'}</Table.Td><Table.Td><OnOff on={p.active} /></Table.Td>
          {can && <Table.Td><Group gap="xs" justify="flex-end"><Button size="xs" variant="outline" onClick={() => setEdit({ ...p, litres: p.litres == null ? '' : Number(p.litres) })}>Edit</Button>
            {!BUILT_IN.includes(p.id) && <Button size="xs" color="red" variant="light" onClick={() => confirmAction(`Delete ${p.name}?`, 'Only a product that was never priced or sold can be deleted. Otherwise switch it off.', 'Delete', async () => { try { await del('/setup/products/' + p.id); ok('Deleted.'); refresh(); } catch (e) { fail(e); } })}>Delete</Button>}</Group></Table.Td>}</Table.Tr>)}
      </Table.Tbody></Table></Card>
      {edit && <Modal opened onClose={() => setEdit(null)} title={edit.isNew ? 'Add product' : 'Edit ' + edit.name}><Stack>
        <CodeField kind="products" isNew={!!edit.isNew} value={edit.code} onChange={(v) => setEdit({ ...edit, code: v })} />
        <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
        <Select label="Kind" allowDeselect={false} disabled={!!edit.kindLocked} description={edit.kindLocked ?? undefined} value={edit.kind} onChange={(v) => setEdit({ ...edit, kind: v })} data={(KINDS.includes(edit.kind) ? KINDS : [...KINDS, edit.kind]).map((k) => ({ value: k, label: KIND[k] }))} />
        {(edit.kind === 'BOTTLE' || edit.kind === 'OPEN_WATER') && <NumberInput label="Litres each" description="Counted in litres sold and against the water meter." min={0} decimalScale={2} value={edit.litres} onChange={(v) => setEdit({ ...edit, litres: v })} />}
        {edit.kind === 'GOODS' && <Checkbox label="Count its stock (bought, handed over, counted at the day close)" checked={edit.trackStock} onChange={(e) => setEdit({ ...edit, trackStock: e.currentTarget.checked })} />}
        <Checkbox label="On (offered for new sales)" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} />
        <Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button loading={saving} disabled={!codeReady(edit.code) || edit.name.trim().length < 2 || (edit.kind === 'BOTTLE' && edit.litres === '')} onClick={save}>Save</Button></Actions>
      </Stack></Modal>}
    </Stack>
  );
}

// ------------------------------------------------------------------ loyalty points

const STATE: Record<string, [string, string]> = { current: ['In force', 'green'], upcoming: ['Upcoming', 'orange'], past: ['Past', 'gray'] };

/** Points per product from a date on, a sign-up bonus, and every rule there has been. */
export function LoyaltyPoints() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const products = (useProducts().data ?? []).filter((p) => ['BOTTLE', 'OPEN_WATER', 'GOODS'].includes(p.kind));
  const rules = useQuery({ queryKey: ['loyalty'], queryFn: () => api<any[]>('/loyalty/rules') });
  const cur = rules.data?.find((r) => r.state === 'current') ?? null;
  const [draft, setDraft] = useState<{ from: string; points: Record<string, number>; signupPts: number; signupAfter: number } | null>(null);
  const f = draft ?? { from: todayPk(), points: cur?.points ?? {}, signupPts: cur?.signupPts ?? 0, signupAfter: cur?.signupAfter ?? 0 };
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? id, refresh = () => qc.invalidateQueries({ queryKey: ['loyalty'] });
  const text = (r: any) => Object.entries(r.points).filter(([, n]) => n).map(([id, n]) => `${name(id)}: ${n}`).join(' · ') || 'No points';
  const bonus = (r: any) => (r.signupPts ? `${num(r.signupPts)} points after ${r.signupAfter} × 19L` : 'None');
  const save = () => confirmAction(`Save points from ${dateLabel(f.from)}?`, <>{text(f)}. Sign-up bonus: {bonus(f)}. Points customers already have do not change.</>, 'Save', async () => {
    const { R19 = 0, ...rest } = f.points;
    try { await post('/loyalty/rules', { effectiveFrom: f.from, per19: R19, points: Object.fromEntries(Object.entries(rest).filter(([, n]) => n)), signupPts: f.signupPts, signupAfter: f.signupAfter }); ok('Saved.'); setDraft(null); refresh(); } catch (e) { fail(e); }
  }, false);
  return (
    <Stack>
      <Card><Text fw={600}>In force today</Text>{cur ? <><Text>{text(cur)}</Text><Text size="sm" c="dimmed">Sign-up bonus: {bonus(cur)} · since {dateLabel(cur.effectiveFrom)}</Text></> : <Text size="sm">No points are given yet.</Text>}<Text size="xs" c="dimmed" mt={4}>Points last 12 months and are spent only in the customer app's store.</Text></Card>
      {can && <Card><Text fw={600} mb="xs">Set points</Text><Stack>
        <Group><TextInput type="date" label="Effective from" min={todayPk()} value={f.from} onChange={(e) => setDraft({ ...f, from: e.currentTarget.value })} /></Group>
        <div><span className="cb-label">Points for each one sold</span><Text size="xs" c="dimmed" mb={6}>Open water is counted per litre. 0 = no points.</Text>
          <SimpleGrid cols={{ base: 2, sm: 3, lg: 4 }}>{products.filter((p) => p.active || f.points[p.id]).map((p) => <NumberInput key={p.id} label={p.name} min={0} allowDecimal={false} value={f.points[p.id] ?? 0} onChange={(v) => setDraft({ ...f, points: { ...f.points, [p.id]: Number(v) || 0 } })} />)}</SimpleGrid></div>
        <Group><NumberInput label="Sign-up bonus (points)" description="Given once. 0 = no bonus." min={0} allowDecimal={false} value={f.signupPts} onChange={(v) => setDraft({ ...f, signupPts: Number(v) || 0 })} /><NumberInput label="Given after how many 19L" description="Bottles since registering" min={0} allowDecimal={false} value={f.signupAfter} onChange={(v) => setDraft({ ...f, signupAfter: Number(v) || 0 })} /></Group>
        <Actions>{draft && <Button variant="default" onClick={() => setDraft(null)}>Cancel</Button>}<Button disabled={!draft || !f.from || f.from < todayPk()} onClick={save}>Save</Button></Actions>
      </Stack></Card>}
      <Card flush><Text fw={600} fz={15} className="cb-card-head">History</Text><Table><Table.Thead><Table.Tr><Th>From</Th><Th>Points</Th><Th>Sign-up bonus</Th><Th>Status</Th><Th>Set by</Th><Th /></Table.Tr></Table.Thead><Table.Tbody>
        {(rules.data ?? []).map((r) => <Table.Tr key={r.id}><Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(r.effectiveFrom)}</Table.Td><Table.Td>{text(r)}</Table.Td><Table.Td>{bonus(r)}</Table.Td><Table.Td><StatusBadge color={STATE[r.state][1]}>{STATE[r.state][0]}</StatusBadge></Table.Td><Table.Td>{r.by ?? '–'}{r.setAt && <Text size="xs" c="dimmed">{dateLabel(r.setAt)} {timeLabel(r.setAt)}</Text>}</Table.Td>
          <Table.Td>{can && r.state === 'upcoming' && <Group gap="xs" wrap="nowrap" justify="flex-end"><Button size="xs" variant="outline" onClick={() => setDraft({ from: r.effectiveFrom, points: r.points, signupPts: r.signupPts, signupAfter: r.signupAfter })}>Edit</Button><Button size="xs" color="red" variant="light" onClick={() => confirmAction('Delete these points?', `They would start on ${dateLabel(r.effectiveFrom)}. The points in force until then carry on.`, 'Delete', async () => { try { await del('/loyalty/rules/' + r.id); ok('Deleted.'); refresh(); } catch (e) { fail(e); } })}>Delete</Button></Group>}</Table.Td></Table.Tr>)}
      </Table.Tbody></Table>{rules.data && !rules.data.length && <Empty>No points set yet.</Empty>}</Card>
    </Stack>
  );
}

// ------------------------------------------------------------------ expense categories and sales people

function NameList({ path, queryKey, noun, hint, columns, cells, removable, fixed }: { path: string; queryKey: string; noun: string; hint: string; columns: string[]; cells: (r: any) => string[]; removable: (r: any) => boolean; fixed?: (r: any) => boolean }) {
  const qc = useQueryClient();
  const can = useCanEdit();
  const { data = [] } = useQuery({ queryKey: [queryKey], queryFn: () => api<any[]>(path) });
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const run = async (f: () => Promise<any>, msg: string) => { try { await f(); ok(msg); qc.invalidateQueries({ queryKey: [queryKey] }); return true; } catch (e) { fail(e); return false; } };
  return (
    <Stack>
      {can && <Card p="sm"><Group align="flex-end"><TextInput label={'New ' + noun} value={name} onChange={(e) => setName(e.currentTarget.value)} /><Button ml="auto" disabled={name.trim().length < 2} onClick={async () => { if (await run(() => post(path, { name }), 'Added.')) setName(''); }}>Add</Button></Group><Text size="xs" c="dimmed" mt="xs">{hint}</Text></Card>}
      <Card flush><Table><Table.Thead><Table.Tr><Th>Name</Th>{columns.map((c) => <Th key={c} right>{c}</Th>)}<Th>Status</Th>{can && <Th />}</Table.Tr></Table.Thead><Table.Tbody>
        {data.map((r) => <Table.Tr key={r.id}><Table.Td>{r.name}{fixed?.(r) && <Text size="xs" c="dimmed">Filled in by the app</Text>}</Table.Td>{cells(r).map((v, i) => <R key={i}>{v}</R>)}<Table.Td><OnOff on={r.active} /></Table.Td>
          {can && <Table.Td><Group gap="xs" justify="flex-end"><Button size="xs" variant="outline" onClick={() => setEdit({ id: r.id, name: r.name })}>Rename</Button>
            {!fixed?.(r) && <Button size="xs" variant="default" onClick={() => run(() => patch(`${path}/${r.id}`, { active: !r.active }), r.active ? r.name + ' switched off.' : r.name + ' switched on.')}>{r.active ? 'Switch off' : 'Switch on'}</Button>}
            {removable(r) && <Button size="xs" color="red" variant="light" onClick={() => confirmAction(`Delete ${r.name}?`, 'It was never used, so nothing else changes.', 'Delete', () => run(() => del(`${path}/${r.id}`), 'Deleted.'))}>Delete</Button>}</Group></Table.Td>}</Table.Tr>)}
      </Table.Tbody></Table>{!data.length && <Empty>Nothing here yet.</Empty>}</Card>
      {edit && <Modal opened onClose={() => setEdit(null)} title="Rename"><Stack><TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} /><Actions><Button variant="default" onClick={() => setEdit(null)}>Cancel</Button><Button disabled={edit.name.trim().length < 2} onClick={async () => { if (await run(() => patch(`${path}/${edit.id}`, { name: edit.name }), 'Saved.')) setEdit(null); }}>Save</Button></Actions></Stack></Modal>}
    </Stack>
  );
}

export const ExpenseCategories = () => <NameList path="/setup/expense-categories" queryKey="expense-categories" noun="category" hint="Renaming also changes the name on past expenses. Switch a category off to stop using it; its past expenses stay." columns={['Spent this month', 'Spent in total', 'Entries']} cells={(c) => [pkr(c.spentThisMonth), pkr(c.spentTotal), num(c.entries)]} removable={(c) => c.canDelete} fixed={(c) => c.automatic} />;
export const SalesPeople = () => <NameList path="/setup/sales-people" queryKey="sales-people" noun="sales person" hint="Pick a customer's sales person when adding the customer, or under Edit on the Customers page." columns={['Customers']} cells={(p) => [num(p.customers)]} removable={(p) => !p.customers} />;

// ------------------------------------------------------------------ rider entries

export function RiderEntries() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const { data } = useQuery({ queryKey: ['rider-rules'], queryFn: () => api('/setup/rider-rules') });
  const [v, setV] = useState<number | null>(null);
  if (!data) return null;
  return (
    <Card><Text fw={600}>Deliveries without a QR scan</Text><Text size="sm" c="dimmed" mb="sm">When a customer's QR cannot be scanned, the rider enters the delivery without it and you allocate it in Approvals. This is the most cash a rider can enter on one such delivery.</Text>
      {!can ? <Text fw={600}>Most cash without QR: {pkr(data.noQrCashLimit)}</Text> : <Group align="flex-end"><NumberInput label="Most cash without QR (PKR)" min={0} allowDecimal={false} thousandSeparator="," value={v ?? data.noQrCashLimit} onChange={(n) => setV(Number(n) || 0)} />
        <Button ml="auto" disabled={v == null || v === data.noQrCashLimit} onClick={async () => { try { await put('/setup/rider-rules', { noQrCashLimit: v }); ok('Saved.'); setV(null); qc.invalidateQueries({ queryKey: ['rider-rules'] }); } catch (e) { fail(e); } }}>Save</Button></Group>}
      <Text size="xs" c="dimmed" mt="xs">Applies from the rider's next entry. To correct an entry a rider already made, use Rider activity.</Text></Card>
  );
}

// ------------------------------------------------------------------ data

export function DataCheck() {
  const qc = useQueryClient();
  const can = useCanEdit();
  const { data: d } = useQuery({ queryKey: ['data-check'], queryFn: () => api('/setup/data') });
  if (!d) return null;
  const c = d.counts, bad = d.checks.filter((x: any) => x.count), fixable = bad.some((x: any) => x.repairable);
  return (
    <Stack>
      <SimpleGrid cols={{ base: 2, md: 3 }}>
        <Stat label="Customers" value={num(c.customers)} sub={`${num(c.activeCustomers)} active`} /><Stat label="Entries" value={num(c.transactions)} sub={d.firstEntry ? `${dateLabel(d.firstEntry)} to ${dateLabel(d.lastEntry)}` : 'None yet'} /><Stat label="Active staff" value={num(c.staff)} />
        <Stat label="Handovers" value={num(c.handovers)} /><Stat label="Audit trail" value={num(c.auditEntries)} sub="Changes recorded" />
      </SimpleGrid>
      <Card><Text fw={600} mb="xs">Data check</Text><Table><Table.Tbody>{d.checks.map((x: any) => <Table.Tr key={x.key}><Table.Td w={36}><Text span fw={700} c={x.count ? 'red.7' : 'green'}>{x.count ? '✕' : '✓'}</Text></Table.Td><Table.Td>{x.label}</Table.Td><Table.Td><Text size="sm" c={x.count ? 'red.7' : 'dimmed'}>{x.count ? `${num(x.count)} missing or wrong` : 'OK'}</Text></Table.Td></Table.Tr>)}</Table.Tbody></Table>
        {!bad.length && <Text size="sm" c="teal.8" mt="xs">Nothing is missing.</Text>}
        {bad.some((x: any) => !x.repairable) && <Alert color="red" mt="xs">Entries that do not balance cannot be repaired here. Contact your developer.</Alert>}
        <Actions mt="sm"><Button variant="default" onClick={() => qc.invalidateQueries({ queryKey: ['data-check'] })}>Check again</Button>{can && <Button disabled={!fixable} onClick={() => confirmAction('Repair the data?', 'Missing accounts are created. No entry is changed or deleted.', 'Repair', async () => { try { const r = await post('/setup/data/repair'); ok(`${r.repaired} repaired.`); qc.invalidateQueries(); } catch (e) { fail(e); } }, false)}>Repair</Button>}</Actions></Card>
    </Stack>
  );
}
