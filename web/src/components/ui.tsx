import { ReactNode, useMemo, useState } from 'react';
import { Alert, Anchor, Badge, Button, Group, MultiSelect, Paper, ScrollArea, Stack, Table, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { ColumnDef, flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, SortingState, useReactTable } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { ApiError } from '../api';
import { todayPk } from '../format';

export const ok = (message: string) => notifications.show({ color: 'teal', message });
export const fail = (e: unknown) => notifications.show({ color: 'red', title: 'Not saved', message: e instanceof ApiError ? e.message : String(e) });

/** Every delete / reject / decline / deactivate / cancel asks first. */
export function confirmAction(title: string, text: ReactNode, label: string, onConfirm: () => unknown, danger = true) {
  modals.openConfirmModal({ title, children: <Text size="sm">{text}</Text>, labels: { confirm: label, cancel: 'Back' }, confirmProps: { color: danger ? 'red' : 'teal' }, onConfirm });
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap"><Title order={2}>{title}</Title>{actions}</Group>
      {children}
    </Stack>
  );
}

export const Card = ({ children, p = 'md' }: { children: ReactNode; p?: string }) => <Paper withBorder radius="md" p={p}>{children}</Paper>;

export function Stat({ label, value, sub, color, link, to }: { label: string; value: ReactNode; sub?: ReactNode; color?: string; link?: string; to?: string }) {
  return (
    <Card>
      <Text size="sm" c="dimmed">{label}</Text>
      <Text fw={700} fz={24} c={color}>{value}</Text>
      {sub && <Text size="xs" c="dimmed" component="div">{sub}</Text>}
      {to && <Anchor component={Link} to={to} size="xs">{link}</Anchor>}
    </Card>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <Alert color="gray" variant="light">{children}</Alert>;
export const StatusBadge = ({ color, children }: { color: string; children: ReactNode }) => <Badge color={color} variant="light" radius="sm" miw="max-content">{children}</Badge>;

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

export const Csv = ({ name, rows }: { name: string; rows: () => Record<string, unknown>[] }) => <Button variant="default" onClick={() => downloadCsv(name, rows())}>Export CSV</Button>;
export const Bar = ({ children }: { children: ReactNode }) => <Group justify="space-between" wrap="wrap" align="end">{children}</Group>;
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
  return <MultiSelect label={label} placeholder={value.length ? undefined : 'All'} data={data} value={value} onChange={onChange} w={w} searchable clearable nothingFoundMessage="Nothing found" />;
}

export interface TreeRow { id: string; label: ReactNode; values: ReactNode[]; children?: TreeRow[]; bold?: boolean; to?: string }

/** A table whose rows open to show what they are made of. */
export function TreeTable({ first, columns, rows, open: start = [] }: { first: string; columns: string[]; rows: TreeRow[]; open?: string[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set(start));
  const all = useMemo(() => { const out: string[] = []; const walk = (rs: TreeRow[]) => rs.forEach((r) => { if (r.children?.length) { out.push(r.id); walk(r.children); } }); walk(rows); return out; }, [rows]);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const draw = (rs: TreeRow[], depth: number): ReactNode[] => rs.flatMap((r) => {
    const kids = !!r.children?.length, shown = open.has(r.id);
    return [
      <Table.Tr key={r.id} fw={r.bold ? 700 : undefined} bg={r.bold ? 'gray.0' : undefined}>
        <Table.Td pl={12 + depth * 20} style={{ position: 'sticky', left: 0, background: r.bold ? 'var(--mantine-color-gray-0)' : 'var(--mantine-color-body)', zIndex: 1 }}>
          {kids ? <UnstyledButton onClick={() => toggle(r.id)} aria-expanded={shown} fz="sm" fw="inherit"><Text span c="teal.8" w={18} style={{ display: 'inline-block' }}>{shown ? '▾' : '▸'}</Text>{r.label}</UnstyledButton>
            : r.to ? <Anchor component={Link} to={r.to} size="sm" pl={18}>{r.label}</Anchor> : <Text span size="sm" fw="inherit" pl={18}>{r.label}</Text>}
        </Table.Td>
        {r.values.map((v, i) => <R key={i}>{v}</R>)}
      </Table.Tr>,
      ...(kids && shown ? draw(r.children!, depth + 1) : []),
    ];
  });
  return (
    <Stack gap="xs">
      <Group gap="xs"><Button size="xs" variant="default" onClick={() => setOpen(new Set(all))}>Expand all</Button><Button size="xs" variant="default" onClick={() => setOpen(new Set())}>Collapse all</Button></Group>
      <ScrollArea><Table withTableBorder verticalSpacing={6} miw={280 + columns.length * 105}>
        <Table.Thead><Table.Tr><Table.Th miw={260} style={{ position: 'sticky', left: 0, background: 'var(--mantine-color-body)', zIndex: 1 }}>{first}</Table.Th>{columns.map((c) => <Th key={c} right>{c}</Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{draw(rows, 0)}</Table.Tbody>
      </Table></ScrollArea>
    </Stack>
  );
}

/** Sortable, searchable table. */
export function DataTable<T>({ data, columns, search = true, empty = 'Nothing to show.', onRow }: { data: T[]; columns: ColumnDef<T, any>[]; search?: boolean; empty?: string; onRow?: (r: T) => void }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [filter, setFilter] = useState('');
  const table = useReactTable({ data, columns, state: { sorting, globalFilter: filter }, onSortingChange: setSorting, onGlobalFilterChange: setFilter, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel() });
  const rows = table.getRowModel().rows;
  return (
    <Stack gap="xs">
      {search && <TextInput placeholder="Search" value={filter} onChange={(e) => setFilter(e.currentTarget.value)} maw={320} />}
      <ScrollArea>
        <Table striped highlightOnHover verticalSpacing="xs" miw={600}>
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
    </Stack>
  );
}

export function useMemoCols<T>(f: () => ColumnDef<T, any>[], deps: unknown[] = []) { return useMemo(f, deps); } // eslint-disable-line

export { Button };
