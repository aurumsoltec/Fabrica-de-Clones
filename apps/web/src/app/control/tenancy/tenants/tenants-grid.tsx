'use client';

import { useRouter } from 'next/navigation';
import { StatusChip, translate } from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';

export interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: string;
}

/**
 * P23.03 AC-1/AC-4 — `controlTenantViewSchema` (`api-contracts.md` §5) has no
 * plan or consumption field at all (no Control read route joins tenant to
 * plan/usage) — the "plan and consumption mini-meter" column §33.2 asks for
 * is not fetchable without inventing a resource (NG1), so this grid states
 * that plainly as a column note rather than a fabricated figure. `suspended`
 * renders with `StatusChip`'s own danger tone (AC-4's "danger tint") and the
 * row stays exactly as openable as any other (`onOpenRow` never checks
 * status) — nothing about a suspended tenant is hidden.
 */
export function TenantsGrid({ rows, status }: { rows: readonly TenantRow[]; status: 'ready' | 'empty' | 'error' }) {
  const router = useRouter();

  const columns: GridColumn<TenantRow>[] = [
    { id: 'name', header: translate('controlTenants.nameLabel'), truncation: 'none', render: (r) => r.name },
    { id: 'slug', header: translate('controlTenants.slugLabel'), truncation: 'none', render: (r) => r.slug },
    { id: 'status', header: translate('controlTenants.statusLabel'), truncation: 'none', render: (r) => <StatusChip vocabulary="tenant" state={r.status} /> },
    {
      id: 'plan',
      header: translate('controlTenants.planColumn'),
      truncation: 'none',
      render: () => <span className="vyra-type-body-sm" data-unavailable="true">{translate('controlTenants.planUnavailable')}</span>,
    },
    {
      id: 'createdAt',
      header: translate('controlTenants.createdColumn'),
      truncation: 'none',
      render: (r) => new Date(r.createdAt).toLocaleDateString('pt-BR', { dateStyle: 'medium' }),
    },
  ];

  return (
    <DataGrid
      caption={translate('controlTenants.gridCaption')}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      status={status}
      onOpenRow={(row) => router.push(`/control/tenancy/tenants/${row.id}`)}
    />
  );
}
