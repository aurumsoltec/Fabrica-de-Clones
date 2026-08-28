import { Select, translate } from '@vyra/ui';
import { apiCall } from '../lib/api';

interface StudioTenantView {
  id: string;
  name: string;
  slug: string;
  status: string;
}

/**
 * Every Studio route that reads content items/knowledge sources requires an
 * explicit `tenantId` (`api-contracts.md` §4's own rule — internal routes
 * accept no session-derived tenant). This is the one shared "pick a client"
 * control every such screen reuses, backed by `GET /studio/tenants`
 * (`studio-ops.controller.ts`) — never a screen-local hand-typed tenant id
 * input.
 */
export async function TenantOptions(cookieHeader: string): Promise<ReadonlyArray<{ value: string; label: string }>> {
  try {
    const result = await apiCall<{ data: StudioTenantView[] }>('GET', '/studio/tenants', { cookieHeader });
    return result.body.data.map((t) => ({ value: t.id, label: `${t.name} (${t.slug})` }));
  } catch {
    return [];
  }
}

export function TenantSelect({
  options,
  defaultValue,
}: {
  options: ReadonlyArray<{ value: string; label: string }>;
  defaultValue?: string;
}) {
  return (
    <Select
      name="tenantId"
      label={translate('studioTenantPicker.label')}
      options={[{ value: '', label: translate('studioTenantPicker.placeholder') }, ...options]}
      defaultValue={defaultValue ?? ''}
      required
    />
  );
}
