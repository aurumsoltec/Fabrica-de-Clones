import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type { TransitionActor } from '../../../src/modules/workflow/domain/actor';
import { seedCommercialFixture } from '../../../../../packages/database/test/support/commercial-fixtures';
import type { TestApp } from '../../identity/support/test-app';

/**
 * A fully-seeded tenant: subscription/entitlement (P6), an active consent
 * covering `requestedUse` (P5), a live digital twin with a capability
 * snapshot supporting `engine` (P5.04, G-3), and a ready INSTANT voice clone
 * (P5.05) — every precondition T01-T23's happy path needs, seeded once via
 * raw SQL against the `admin` (superuser) connection, the same way P6's own
 * `seedCommercialFixture` does.
 */
export interface WorkflowFixture {
  tenantId: string;
  portalUserId: string;
  /** For a test that needs a real HTTP session, not only an engine-level `TransitionActor` (`portalActor`). */
  portalEmail: string;
  portalPassword: string;
  internalUsers: Record<InternalRoleToken, string>;
  identityOwnerId: string;
  consentId: string;
  digitalTwinId: string;
  capabilitySnapshotId: string;
  voiceCloneId: string;
  cycleId: string;
  requestedUse: string;
  engine: string;
}

export type InternalRoleToken =
  | 'SUPER_ADMIN' | 'ADMIN' | 'OPERATIONS_MANAGER' | 'CONTENT_STRATEGIST' | 'QA_REVIEWER' | 'PUBLISHER';

const INTERNAL_ROLES: InternalRoleToken[] = [
  'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER',
];

export const REQUESTED_USE = 'marketing_video';
export const ENGINE = 'avatar-v';

export async function seedWorkflowFixture(t: TestApp): Promise<WorkflowFixture> {
  const admin: Client = t.admin as unknown as Client;

  const portal = await t.seedPortalUser();
  const tenantId = portal.tenantId!;

  const internalUsers = {} as Record<InternalRoleToken, string>;
  for (const role of INTERNAL_ROLES) {
    const user = await t.seedInternalUser({ internalRole: role });
    internalUsers[role] = user.id;
  }

  const commercial = await seedCommercialFixture(admin, tenantId, 'growth');

  const identityOwnerId = randomUUID();
  await admin.query(
    `INSERT INTO identity_owner (id, tenant_id, full_name) VALUES ($1, $2, $3)`,
    [identityOwnerId, tenantId, 'Workflow Fixture Owner'],
  );

  const consentId = randomUUID();
  await admin.query(
    `INSERT INTO consent
       (id, tenant_id, identity_owner_id, scope, consent_version, evidence_ref, valid_from, granted_by)
     VALUES ($1, $2, $3, $4::jsonb, 1, 'fixture-evidence', now() - interval '1 day', $5)`,
    [consentId, tenantId, identityOwnerId, JSON.stringify({ allowedUses: [REQUESTED_USE] }), internalUsers.OPERATIONS_MANAGER],
  );

  const capabilitySnapshotId = randomUUID();
  await admin.query(
    `INSERT INTO provider_capability_snapshot (id, provider_ref, capabilities)
     VALUES ($1, $2::jsonb, $3::jsonb)`,
    [
      capabilitySnapshotId,
      JSON.stringify({ vendor: 'mock', externalId: 'fixture-provider' }),
      JSON.stringify([{ name: ENGINE, supported: true }]),
    ],
  );

  const digitalTwinId = randomUUID();
  await admin.query(
    `INSERT INTO digital_twin (id, tenant_id, provider_ref, engine, status, capability_snapshot_id, consent_id)
     VALUES ($1, $2, $3::jsonb, $4, 'active', $5, $6)`,
    [
      digitalTwinId, tenantId,
      JSON.stringify({ vendor: 'mock', externalId: 'fixture-twin' }),
      ENGINE, capabilitySnapshotId, consentId,
    ],
  );

  const voiceCloneId = randomUUID();
  await admin.query(
    `INSERT INTO voice_clone (id, tenant_id, provider_ref, kind, status, consent_id, verification_state)
     VALUES ($1, $2, $3::jsonb, 'INSTANT', 'ready', $4, 'not_required')`,
    [voiceCloneId, tenantId, JSON.stringify({ vendor: 'mock', externalId: 'fixture-voice' }), consentId],
  );

  return {
    tenantId,
    portalUserId: portal.id,
    portalEmail: portal.email,
    portalPassword: portal.password,
    internalUsers,
    identityOwnerId,
    consentId,
    digitalTwinId,
    capabilitySnapshotId,
    voiceCloneId,
    cycleId: commercial.cycleId,
    requestedUse: REQUESTED_USE,
    engine: ENGINE,
  };
}

export function portalActor(fixture: WorkflowFixture): TransitionActor {
  return { kind: 'user', userId: fixture.portalUserId, type: 'portal', roles: ['portal_user'], tenantId: fixture.tenantId };
}

export function internalActor(fixture: WorkflowFixture, role: InternalRoleToken): TransitionActor {
  return { kind: 'user', userId: fixture.internalUsers[role], type: 'internal', roles: [role], tenantId: null };
}

export const SYSTEM_ACTOR: TransitionActor = { kind: 'system' };

/**
 * A real `social_connection` row (migration 0026, P13.02) — `scheduled_
 * publication.channel_id` FKs to it, so any test driving T17 with a
 * caller-chosen `channelId` must seed one first.
 */
export async function seedSocialConnection(admin: Client, tenantId: string, channelId: string = randomUUID()): Promise<string> {
  await admin.query(
    `INSERT INTO social_connection
       (id, tenant_id, platform, external_account_ref, access_token_ciphertext, status)
     VALUES ($1, $2, 'instagram', $3, $4, 'active')`,
    [channelId, tenantId, `fixture-account-${channelId}`, Buffer.from('fixture-ciphertext')],
  );
  return channelId;
}

export function correlationId(): string {
  return randomUUID();
}

/**
 * Seeds a `content_item` directly in an arbitrary state, bypassing the
 * engine entirely — test-only, for probing `TransitionStateMismatchError`.
 * A transition's idempotency key is item-scoped (e.g. T02's is
 * `${item.id}+briefing`), so re-firing a transition on an item that already
 * legitimately passed through it is a *replay*, not a fresh wrong-state
 * attempt — the only way to observe the state guard for such a transition is
 * an item that reached its state through a path other than the engine.
 */
export async function seedBareContentItem(
  t: TestApp,
  fixture: WorkflowFixture,
  state: string,
): Promise<string> {
  const admin: Client = t.admin as unknown as Client;
  const requestId = randomUUID();
  await admin.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'bare fixture', 'instagram', $3)`,
    [requestId, fixture.tenantId, fixture.portalUserId],
  );
  const itemId = randomUUID();
  await admin.query(
    `INSERT INTO content_item (id, tenant_id, request_id, state) VALUES ($1, $2, $3, $4)`,
    [itemId, fixture.tenantId, requestId, state],
  );
  return itemId;
}
