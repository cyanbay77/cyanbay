import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateLabel, timeLabel } from '../format';
import { DataTable, Page, downloadCsv, Button } from '../components/ui';

export default function Audit() {
  const { data = [] } = useQuery({ queryKey: ['audit'], queryFn: () => api<any[]>('/audit', { query: { take: 1000 } }) });
  return (
    <Page title="Audit trail" actions={<Button variant="default" onClick={() => downloadCsv('audit', data.map((r) => ({ when: r.at, who: r.actorName, action: r.action, target: r.target, reason: r.reason ?? '' })))}>Export CSV</Button>}>
      <DataTable data={data} columns={[
        { header: 'When', accessorKey: 'at', cell: (c) => dateLabel(c.getValue()) + ' ' + timeLabel(c.getValue()) },
        { header: 'Who', accessorKey: 'actorName' }, { header: 'Action', accessorKey: 'action' }, { header: 'What', accessorKey: 'target' }, { header: 'Reason', accessorKey: 'reason' },
      ]} />
    </Page>
  );
}
