import { randomUUID } from 'node:crypto';
import { domainEventNameSchema, type DomainEventName } from '@vyra/contracts';
import type { TenantTransaction } from './tenant-context';

/**
 * Transactional outbox writer (P7.01).
 *
 * `writeDomainEvent` takes the *same* `TenantTransaction` a state change is
 * already running inside — the one `withTenant` (P2.06) opened — so the insert
 * shares that transaction's COMMIT/ROLLBACK (AC-1, ADR-0009 EX-P7-01). There is
 * no separate "publish" step here: publication is the relay's job (P7.02).
 */

export interface WriteDomainEventInput {
  /** A `DomainEventName` from `@vyra/contracts` (AC-3) — validated, never freeform. */
  type: DomainEventName;
  payload: Record<string, unknown>;
  correlationId: string;
  causationId?: string | null;
  schemaVersion: number;
  /**
   * Defaults to the transaction's tenant. Only a platform-scoped transaction
   * may explicitly write NULL (a platform-level event); passing a tenant id
   * that differs from the transaction's own is rejected, mirroring the
   * scope-widening guard `withTenant` itself applies.
   */
  tenantId?: string | null;
}

export class DomainEventTenantMismatchError extends Error {
  constructor() {
    super(
      'writeDomainEvent: an explicit tenantId must match the transaction\'s own tenant, ' +
        'or be omitted. An outbox row cannot claim a different tenant than the state change ' +
        'that produced it.',
    );
    this.name = 'DomainEventTenantMismatchError';
  }
}

/** AC-2 — carries type, payload, tenant, correlation id and publication status (NULL = unpublished). */
export async function writeDomainEvent(
  tx: TenantTransaction,
  input: WriteDomainEventInput,
): Promise<{ id: string }> {
  domainEventNameSchema.parse(input.type);

  let tenantId: string | null;
  if (input.tenantId === undefined) {
    tenantId = tx.scope === 'platform' ? null : tx.tenantId;
  } else if (input.tenantId === null) {
    if (tx.scope !== 'platform') throw new DomainEventTenantMismatchError();
    tenantId = null;
  } else {
    if (input.tenantId !== tx.tenantId) throw new DomainEventTenantMismatchError();
    tenantId = input.tenantId;
  }

  const id = randomUUID();
  await tx.client.query(
    `INSERT INTO domain_event
       (id, tenant_id, type, payload, correlation_id, causation_id, schema_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      tenantId,
      input.type,
      JSON.stringify(input.payload),
      input.correlationId,
      input.causationId ?? null,
      input.schemaVersion,
    ],
  );

  return { id };
}
