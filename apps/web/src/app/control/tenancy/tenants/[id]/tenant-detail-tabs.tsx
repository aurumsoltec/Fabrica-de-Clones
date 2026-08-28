'use client';

import { useState } from 'react';
import { EmptyState, SegmentedControl, StatusChip, translate } from '@vyra/ui';
import { TenantStatusControl } from '../tenant-forms';
import type { TenantRow } from '../tenants-grid';

export interface TenantAuditRow {
  id: string;
  action: string;
  actorUserId: string | null;
  occurredAt: string;
  correlationId: string | null;
}

export interface TenantIntegrationRow {
  id: string;
  platform: string;
  status: string;
  tokenExpiresAt: string | null;
}

const TABS = ['overview', 'plan', 'users', 'integrations', 'audit'] as const;
type Tab = (typeof TABS)[number];

export interface TenantDetailTabsProps {
  tenant: TenantRow;
  auditRows: readonly TenantAuditRow[] | null;
  integrationRows: readonly TenantIntegrationRow[] | null;
}

/**
 * P23.03 AC-1 — `L-object` with Overview/Plan/Users/Integrations/Audit tabs,
 * composed from `SegmentedControl` (P18's own tab-shaped control,
 * `role="tablist"`) rather than a new Tabs primitive (NG4). Plan and Users
 * have no backing Control read route (`api-contracts.md` §5 joins neither
 * tenant→plan nor tenant→portal-users) — both render `absent-by-design`
 * with the honest reason rather than fabricated content.
 */
export function TenantDetailTabs({ tenant, auditRows, integrationRows }: TenantDetailTabsProps) {
  const [tab, setTab] = useState<Tab>('overview');

  return (
    <div className="vyra-tenant-detail">
      <SegmentedControl
        label={translate('controlTenants.tabsLabel')}
        value={tab}
        onChange={(v) => setTab(v as Tab)}
        options={TABS.map((t) => ({ value: t, label: translate(`controlTenants.tab.${t}` as const) }))}
      />

      {tab === 'overview' && (
        <div className="vyra-tenant-overview">
          <p className="vyra-type-heading-md">{tenant.name}</p>
          <p className="vyra-type-body-sm" data-mono="true">{tenant.slug}</p>
          <StatusChip vocabulary="tenant" state={tenant.status} />
          <p className="vyra-type-body-sm">
            {translate('controlTenants.createdAtLabel', undefined, {
              date: new Date(tenant.createdAt).toLocaleDateString('pt-BR', { dateStyle: 'medium' }),
            })}
          </p>
          <TenantStatusControl
            tenantId={tenant.id}
            currentStatus={tenant.status}
            affectedInFlightNote={translate('controlTenants.affectedCountUnavailable')}
            onDone={() => window.location.reload()}
          />
        </div>
      )}

      {tab === 'plan' && (
        <EmptyState kind="absent-by-design" title={translate('controlTenants.planAbsentTitle')} body={translate('controlTenants.planAbsentBody')} />
      )}

      {tab === 'users' && (
        <EmptyState kind="absent-by-design" title={translate('controlTenants.usersAbsentTitle')} body={translate('controlTenants.usersAbsentBody')} />
      )}

      {tab === 'integrations' && (
        integrationRows === null || integrationRows.length === 0 ? (
          <EmptyState kind="first-run" title={translate('controlTenants.integrationsEmptyTitle')} body={translate('controlTenants.integrationsEmptyBody')} primaryAction={null} />
        ) : (
          <ul className="vyra-tenant-integration-list">
            {integrationRows.map((row) => (
              <li key={row.id}>
                <span className="vyra-type-body-md">{row.platform}</span>
                <StatusChip vocabulary="connection" state={row.status} />
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'audit' && (
        auditRows === null || auditRows.length === 0 ? (
          <EmptyState kind="absent-by-design" title={translate('controlTenants.auditEmptyTitle')} body={translate('controlTenants.auditEmptyBody')} />
        ) : (
          <ul className="vyra-tenant-audit-list">
            {auditRows.map((row) => (
              <li key={row.id}>
                <span className="vyra-type-body-md">{row.action}</span>
                <time className="vyra-type-mono-sm" dateTime={row.occurredAt}>{row.occurredAt}</time>
                {row.correlationId && <span className="vyra-type-mono-sm">{row.correlationId}</span>}
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
