import { ReactNode, useMemo, useState } from 'react';
import { Anchor, Badge, Button, Group, GroupProps, MultiSelect, ScrollArea, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { ColumnDef, flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, SortingState, useReactTable } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { ApiError } from '../api';
import { todayPk } from '../format';

export const ok = (message: string) => notifications.show({ color: 'teal', message });
export const fail = (e: unknown) => notifications.show({ color: 'red', className: 'cb-fail', title: 'Not saved', message: e instanceof ApiError ? e.message : String(e) });

/** Every delete / reject / decline / deactivate / cancel asks first. */
export function confirmAction(title: string, text: ReactNode, label: string, onConfirm: () => unknown, danger = true) {
  modals.openConfirmModal({ title, centered: true, children: <Text component="div" c="gray.8">{text}</Text>, labels: { confirm: label, cancel: 'Back' }, confirmProps: { color: danger ? 'red' : 'teal' }, onConfirm });
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap" gap={8}><Title order={1}>{title}</Title>{actions && <Actions>{actions}</Actions>}</Group>
      {children}
    </Stack>
  );
}

/** Action buttons sit on the right, also when they wrap to their own line. Put Cancel or Back before the main action. */
export const Actions = (props: GroupProps) => <Group justify="flex-end" ml="auto" {...props} />;

/** `flush` lets a table or list run to the edges of the card. */
export const Card = ({ children, p, flush }: { children: ReactNode; p?: 'xs' | 'sm'; flush?: boolean }) => <div className="cb-card" data-pad={p} data-flush={flush || undefined}>{children}</div>;

const ink = (c?: string) => (c ? `var(--mantine-color-${c.includes('.') ? c.replace('.', '-') : c + '-filled'})` : undefined);

/** One figure. `warn` marks something waiting, `small` suits long rows of figures, `top` puts a coloured edge above. */
export function Stat({ label, value, sub, color, link, to, look }: { label: string; value: ReactNode; sub?: ReactNode; color?: string; link?: string; to?: string; look?: 'warn' | 'small' | 'tint' | 'top' }) {
  return (
    <div className="cb-card cb-stat" data-look={look} style={{ color: ink(color) }}>
      <span className="cb-stat-label">{label}</span>
      <span className="cb-stat-value">{value}</span>
      {sub && <div className="cb-stat-sub">{sub}</div>}
      {to && <Anchor component={Link} to={to} size="xs" style={{ alignSelf: 'flex-start' }}>{link}</Anchor>}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="cb-empty">{children}</div>;
export const StatusBadge = ({ color, children, solid }: { color: string; children: ReactNode; solid?: boolean }) => <Badge color={color} variant={solid ? 'filled' : 'light'} miw="max-content">{children}</Badge>;
/** How many things are waiting. */
export const Count = ({ children }: { children: ReactNode }) => <span className="cb-count">{children}</span>;

/** Downloads rows as a CSV file (opens in Excel). */
export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = name + '.csv';
  a.click();
}

export const Csv = ({ name, rows }: { name: string; rows: () => Record<string, unknown>[] }) => <Button variant="outline" onClick={() => downloadCsv(name, rows())}>Export CSV</Button>;
export const Bar = ({ children }: { children: ReactNode }) => <Group className="cb-bar" justify="space-between" wrap="wrap" align="end">{children}</Group>;
/** A right-aligned number cell. */
export const R = ({ children, b, c }: { children?: ReactNode; b?: boolean; c?: string }) => <Table.Td ta="right" fw={b ? 700 : undefined} c={c} style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{children}</Table.Td>;
export const Th = ({ children, right }: { children?: ReactNode; right?: boolean }) => <Table.Th ta={right ? 'right' : undefined} style={{ whiteSpace: 'nowrap' }}>{children}</Table.Th>;
export const CustomerLink = ({ c }: { c: { id: string; name: string; number: string } }) => <Anchor component={Link} to={'/customers/' + c.id} size="sm">{c.name} · {c.number}</Anchor>;

/** From and To dates (up to today). */
export function FromTo({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (d: string) => void; setTo: (d: string) => void }) {
  return <>
    <TextInput type="date" label="From" value={from} max={to || todayPk()} onChange={(e) => setFrom(e.currentTarget.value)} />
    <TextInput type="date" label="To" value={to} min={from} max={todayPk()} onChange={(e) => setTo(e.currentTarget.value)} />
  </>;
}

/** Pick any number of values; nothing picked means all. */
export function Filter({ label, data, value, onChange, w = 190 }: { label: string; data: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; w?: number }) {
  return <MultiSelect label={label} placeholder={value.length ? undefined : 'All'} data={data} value={value} onChange={onChange} w={w} className={value.length ? 'cb-filter' : undefined} searchable clearable nothingFoundMessage="Nothing found" />;
}

export interface TreeRow { id: string; label: ReactNode; values: ReactNode[]; children?: TreeRow[]; bold?: boolean; total?: boolean; to?: string }

/** A table whose rows open to show what they are made of. */
export function TreeTable({ first, columns, rows, open: start = [], head }: { first: string; columns: string[]; rows: TreeRow[]; open?: string[]; head?: ReactNode }) {
  const [open, setOpen] = useState<Set<string>>(new Set(start));
  const all = useMemo(() => { const out: string[] = []; const walk = (rs: TreeRow[]) => rs.forEach((r) => { if (r.children?.length) { out.push(r.id); walk(r.children); } }); walk(rows); return out; }, [rows]);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const draw = (rs: TreeRow[], depth: number): ReactNode[] => rs.flatMap((r) => {
    const kids = !!r.children?.length, shown = open.has(r.id);
    return [
      <Table.Tr key={r.id} fw={r.bold ? 700 : depth === 0 ? 600 : undefined} className={r.total ? 'cb-total' : depth === 0 ? 'cb-opening' : undefined}>
        <Table.Td pl={12 + depth * 20 + (kids ? 0 : 20)}>
          {kids ? <button type="button" className="cb-tree-toggle" onClick={() => toggle(r.id)} aria-expanded={shown}>{r.label}</button>
            : r.to ? <Anchor component={Link} to={r.to} size="sm">{r.label}</Anchor> : r.label}
        </Table.Td>
        {r.values.map((v, i) => <R key={i}>{v}</R>)}
      </Table.Tr>,
      ...(kids && shown ? draw(r.children!, depth + 1) : []),
    ];
  });
  return (
    <Card flush>
      <Group className="cb-card-head" gap={8} justify="space-between"><div>{head}</div><Actions gap={8}><Button size="xs" variant="default" onClick={() => setOpen(new Set(all))}>Expand all</Button><Button size="xs" variant="default" onClick={() => setOpen(new Set())}>Collapse all</Button></Actions></Group>
      <ScrollArea><Table className="cb-tree" miw={280 + columns.length * 105}>
        <Table.Thead><Table.Tr><Table.Th miw={260}>{first}</Table.Th>{columns.map((c) => <Th key={c} right>{c}</Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{draw(rows, 0)}</Table.Tbody>
      </Table></ScrollArea>
    </Card>
  );
}

/** Sortable, searchable table. */
export function DataTable<T>({ data, columns, search = true, empty = 'Nothing to show.', onRow }: { data: T[]; columns: ColumnDef<T, any>[]; search?: boolean; empty?: string; onRow?: (r: T) => void }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [filter, setFilter] = useState('');
  const table = useReactTable({ data, columns, state: { sorting, globalFilter: filter }, onSortingChange: setSorting, onGlobalFilterChange: setFilter, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel() });
  const rows = table.getRowModel().rows;
  return (
    <Stack gap={14}>
      {search && <TextInput type="search" placeholder="Search" aria-label="Search" value={filter} onChange={(e) => setFilter(e.currentTarget.value)} maw={360} />}
      <Card flush>
      <ScrollArea>
        <Table highlightOnHover miw={600}>
          <Table.Thead>
            {table.getHeaderGroups().map((g) => (
              <Table.Tr key={g.id}>{g.headers.map((h) => (
                <Table.Th key={h.id} onClick={h.column.getToggleSortingHandler()} style={{ cursor: h.column.getCanSort() ? 'pointer' : undefined, whiteSpace: 'nowrap' }}>
                  {flexRender(h.column.columnDef.header, h.getContext())}{{ asc: ' ↑', desc: ' ↓' }[h.column.getIsSorted() as string] ?? ''}
                </Table.Th>))}
              </Table.Tr>))}
          </Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.id} onClick={onRow ? () => onRow(r.original) : undefined} style={{ cursor: onRow ? 'pointer' : undefined }}>
                {r.getVisibleCells().map((c) => <Table.Td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</Table.Td>)}
              </Table.Tr>))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      {!rows.length && <Empty>{empty}</Empty>}
      </Card>
    </Stack>
  );
}

export { Button };
