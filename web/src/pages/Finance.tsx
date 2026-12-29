import { useMemo, useState } from 'react';
import { Group, Stack, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { amount, lastDay, monthLabel, prevMonth, thisMonth } from '../format';
import { Bar, Csv, TreeRow, TreeTable } from '../components/ui';

const total = (vs: number[]) => vs.reduce((s, v) => s + v, 0);
const cells = (vs: number[], sum = true, tone?: string) => [...[...vs].reverse(), ...(sum ? [total(vs)] : [])].map((v, i) => <Text key={i} span inherit c={tone === 'net' ? (v < 0 ? 'red.7' : 'green') : tone ?? (v < 0 ? 'red.7' : undefined)}>{amount(v)}</Text>); // latest month first
const heads = (months: string[]) => [...[...months].reverse().map((m) => monthLabel(m) + (m === thisMonth() ? ' (to date)' : '')), 'Total'];
const csvCells = (months: string[], vs: number[], sum = true) => ({ ...Object.fromEntries([...months].reverse().map((m) => [m, vs[months.indexOf(m)]])), Total: sum ? total(vs) : '' });
const Months = ({ to, setTo }: { to: string; setTo: (m: string) => void }) => <TextInput type="month" label="12 months ending" value={to} max={thisMonth()} onChange={(e) => e.currentTarget.value && setTo(e.currentTarget.value)} />;

/** Owner: sales and expenses for twelve months. A line opens to its accounts, an account to its ledger. */
export function ProfitLoss() {
  const [to, setTo] = useState(thisMonth());
  const { data } = useQuery({ queryKey: ['pnl', to], queryFn: () => api('/reports/pnl', { query: { from: prevMonth(to, 11), to } }) });
  const rows = useMemo<TreeRow[]>(() => {
    if (!data) return [];
    const kids = (list: any[]) => list.map((r) => ({ id: r.code, label: r.name, values: cells(r.values), to: `/ledgers?code=${encodeURIComponent(r.code)}&from=${data.months[0]}-01&to=${lastDay(to)}` }));
    return [
      { id: 'sales', label: 'Sales', values: cells(data.totals.revenue), children: kids(data.revenue), bold: true },
      { id: 'expenses', label: 'Expenses', values: cells(data.totals.expenses), children: kids(data.expenses), bold: true },
      { id: 'net', label: 'Net profit', values: cells(data.totals.net, true, 'net'), bold: true, total: true },
    ];
  }, [data, to]);
  return (
    <Stack>
      <Bar><Group><Months to={to} setTo={setTo} /></Group>{data && <Csv name={`profit-and-loss-to-${to}`} rows={() => [
      ...data.revenue.map((r: any) => ({ Section: 'Sales', Line: r.name, ...csvCells(data.months, r.values) })), { Section: 'Sales', Line: 'Total sales', ...csvCells(data.months, data.totals.revenue) },
      ...data.expenses.map((r: any) => ({ Section: 'Expenses', Line: r.name, ...csvCells(data.months, r.values) })), { Section: 'Expenses', Line: 'Total expenses', ...csvCells(data.months, data.totals.expenses) },
      { Section: '', Line: 'Net profit', ...csvCells(data.months, data.totals.net) }]} />}</Bar>
      {data && <TreeTable first="PKR" columns={heads(data.months)} rows={rows} open={['sales', 'expenses']} />}
      <Text size="xs" c="dimmed">By posting date. Sales count when water is delivered or sold, not when cash comes in. Deposits are held for the customer, so they are not sales. Press an account to open its ledger.</Text>
    </Stack>
  );
}

interface Node { label: string; values: number[]; total: number; children?: Node[] }

/** Owner: where the cash came from and went, for twelve months, with what everyone held at the start and end of each. */
export function CashFlow() {
  const [to, setTo] = useState(thisMonth());
  const { data } = useQuery({ queryKey: ['cash-tree', to], queryFn: () => api('/reports/cash-tree', { query: { to } }) });
  const rows = useMemo<TreeRow[]>(() => {
    if (!data) return [];
    const flow = (n: Node, id: string): TreeRow => ({ id, label: n.label, values: cells(n.values), children: n.children?.map((c) => flow(c, id + '/' + c.label)) });
    const held = (k: 'opening' | 'closing') => data.holders.map((h: any) => ({ id: k + h.code, label: h.name, values: [...cells(h[k], false), ''], to: '/ledgers?code=' + encodeURIComponent(h.code) }));
    return [
      { id: 'opening', label: 'Opening cash', values: [...cells(data.opening, false), ''], children: held('opening'), bold: true, total: true },
      { ...flow({ ...data.moneyIn, label: 'Money in' }, 'in'), values: cells(data.moneyIn.values, true, 'green'), bold: true }, { ...flow({ ...data.moneyOut, label: 'Money out' }, 'out'), values: cells(data.moneyOut.values, true, 'red.7'), bold: true },
      { id: 'net', label: 'Net cash flow', values: cells(data.net), bold: true, total: true },
      { id: 'closing', label: 'Closing cash', values: [...cells(data.closing, false), ''], children: held('closing'), bold: true, total: true },
    ];
  }, [data]);
  const lines = () => {
    const flat = (n: Node, path: string[]): Record<string, unknown>[] => [{ Line: [...path, n.label].join(' › '), ...csvCells(data.months, n.values) }, ...(n.children ?? []).flatMap((c) => flat(c, [...path, n.label]))];
    const held = (k: 'opening' | 'closing', t: string) => [{ Line: t, ...csvCells(data.months, data[k], false) }, ...data.holders.map((h: any) => ({ Line: `${t} › ${h.name}`, ...csvCells(data.months, h[k], false) }))];
    return [...held('opening', 'Opening cash'), ...flat({ ...data.moneyIn, label: 'Money in' }, []), ...flat({ ...data.moneyOut, label: 'Money out' }, []), { Line: 'Net cash flow', ...csvCells(data.months, data.net) }, ...held('closing', 'Closing cash')];
  };
  const ties = data?.months.every((_: string, i: number) => data.opening[i] + data.net[i] === data.closing[i]);
  return (
    <Stack>
      <Bar><Group><Months to={to} setTo={setTo} /></Group>{data && <Csv name={`cash-flow-to-${to}`} rows={lines} />}</Bar>
      {data && <TreeTable first="PKR" columns={heads(data.months)} rows={rows} open={['in', 'out']}
        head={<Text size="sm" fw={600} c={ties ? 'green.8' : 'red.7'}>{ties ? '✓ Opening + net cash flow = closing in every month.' : 'Opening + net cash flow does not equal closing. Check Setup › Data.'}</Text>} />}
      <Text size="xs" c="dimmed">All cash with people, JazzCash and bank together, by posting date. Handovers and transfers between them cancel out. Cash sent and not accepted yet is still counted with the sender.</Text>
    </Stack>
  );
}
