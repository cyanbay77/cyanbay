import { useState } from 'react';
import { Select } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';

/** Search customers to act on by name, number or mobile. The admin cannot act on the Master branch's. */
export default function CustomerPicker({ value, onChange, label = 'Customer', status }: { value: string | null; onChange: (id: string | null, c?: any) => void; label?: string; status?: string }) {
  const [q, setQ] = useState('');
  const { data } = useQuery({ queryKey: ['cust-search', q, status], queryFn: () => api('/customers', { query: { q, status, take: 15 } }), enabled: q.trim().length >= 2 });
  const admin = useAuth().me?.role === 'ADMIN';
  const rows = (data?.rows ?? []).filter((c: any) => !(admin && c.area?.isMaster));
  return (
    <Select label={label} searchable clearable placeholder="Name, CB number or mobile" value={value} searchValue={q} onSearchChange={setQ}
      data={rows.map((c: any) => ({ value: c.id, label: `${c.name} · ${c.number} · ${c.phone}` }))}
      onChange={(v) => onChange(v, rows.find((c: any) => c.id === v))} nothingFoundMessage={q.length >= 2 ? 'No customer found' : 'Type at least 2 letters'} filter={({ options }) => options} />
  );
}
