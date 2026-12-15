import { ReactNode, useMemo, useState } from 'react';
import { Alert, Badge, Button, Group, Paper, ScrollArea, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { ColumnDef, flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, SortingState, useReactTable } from '@tanstack/react-table';
import { ApiError } from '../api';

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

export function Stat({ label, value, sub, color }: { label: string; value: ReactNode; sub?: ReactNode; color?: string }) {
  return (
    <Card>
      <Text size="sm" c="dimmed">{label}</Text>
      <Text fw={700} fz={24} c={color}>{value}</Text>
      {sub && <Text size="xs" c="dimmed">{sub}</Text>}
    </Card>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <Alert color="gray" variant="light">{children}</Alert>;
export const StatusBadge = ({ color, children }: { color: string; children: ReactNode }) => <Badge color={color} variant="light" radius="sm">{children}</Badge>;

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
