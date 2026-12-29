import { Checkbox, Stack, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';

export const useProducts = () => useQuery({ queryKey: ['products'], queryFn: () => api<any[]>('/setup/products') });

/** The code people see for a product's internal id. */
export function useProductCode() {
  const { data = [] } = useProducts();
  return (id: string): string => data.find((p) => p.id === id)?.code ?? id;
}

/** Setup is the owner's to change; the admin only looks. */
export const useCanEdit = () => useAuth().me?.role === 'OWNER';

/** A code as typed, or null when the app generates it on save. */
export type CodeValue = string | null;
export const codeReady = (v: CodeValue) => v === null || v.length > 0;

/** Code of a record. New records get one generated unless the owner types his own. */
export function CodeField({ kind, value, onChange, isNew, max = 10, fixed = false }: { kind: 'areas' | 'branches' | 'products' | 'store'; value: CodeValue; onChange: (v: CodeValue) => void; isNew: boolean; max?: number; fixed?: boolean }) {
  const auto = isNew && value === null;
  const next = useQuery({ queryKey: ['next-code', kind], queryFn: () => api<{ code: string }>('/setup/next-code/' + kind), enabled: auto, staleTime: 0, gcTime: 0 });
  const locked = !isNew && fixed;
  return (
    <Stack gap={6}>
      <TextInput label="Code" maxLength={max} disabled={locked} readOnly={auto} value={auto ? next.data?.code ?? '' : value ?? ''} placeholder={auto ? 'Given when saved' : undefined}
        description={auto ? 'The final code is given when you save.' : locked ? 'Cannot be changed.' : `Capital letters and numbers, up to ${max}.${fixed ? ' It cannot be changed later.' : ''}`}
        onChange={(e) => onChange(e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
      {isNew && <Checkbox size="xs" label="Generate automatically" checked={auto} onChange={(e) => onChange(e.currentTarget.checked ? null : '')} />}
    </Stack>
  );
}
