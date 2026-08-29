#!/usr/bin/env -S npx tsx
/**
 * LOCAL / DEVELOPMENT ONLY — seeds one fully-usable demo tenant plus the
 * internal staff roster, for human browser validation of Portal, Studio
 * and Control against a local `apps/api`.
 *
 * Reuses the project's own sanctioned seeding mechanisms rather than
 * inventing new SQL:
 *   - `seedCommercialFixture` (packages/database/test/support) — the same
 *     subscription/billing_cycle/entitlement helper every P6 integration
 *     suite uses.
 *   - The same `seedUser`/MFA-encryption shape
 *     `apps/api/test/identity/support/test-app.ts` uses, so a session
 *     created here is byte-for-byte what a real login produces.
 *
 * Never run against anything but a local, throwaway database — this
 * script's password/TOTP secret are printed to the console in the clear,
 * which is correct for a local demo and would never be correct anywhere
 * real credentials matter.
 */
import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { hashPassword, OWASP_MINIMUM_ARGON2_PARAMS } from '../../packages/security/src/index';
import { encryptMfaSecret } from '../../packages/security/src/mfa-cipher';
import { generateTotpSecret } from '../../packages/security/src/totp';
import { mockSecretValue } from '../../packages/config/src/secrets';
import { seedCommercialFixture } from '../../packages/database/test/support/commercial-fixtures';

const DEMO_PASSWORD = 'Vyra-Demo-Local-9!'; // ff19:allow fixed local-demo password, not a real credential

const INTERNAL_ROLES = ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER'] as const;

function arg(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i === -1 ? fallback : process.argv[i + 1]!;
}

/**
 * The exact same derivation `resolveIdentitySecrets` (apps/api/src/modules/
 * identity/infrastructure/secrets.ts) applies at boot in PROVIDER_MODE=mock
 * — reproduced here so a TOTP secret this script encrypts is decryptable by
 * the real running api process, without touching a live Secrets Manager.
 */
function localMfaEncryptionKey(appEnv: string): Buffer {
  const raw = mockSecretValue(`/vyra/${appEnv}/mfa-encryption-key`);
  return createHash('sha256').update(raw, 'utf8').digest();
}

async function seedUser(
  admin: Client,
  opts: { email: string; internalRole?: (typeof INTERNAL_ROLES)[number]; tenantId?: string; mfaSecret?: string; appEnv: string },
): Promise<string> {
  const id = randomUUID();
  const passwordHash = await hashPassword(DEMO_PASSWORD, OWASP_MINIMUM_ARGON2_PARAMS);
  const mfaEnrolled = Boolean(opts.mfaSecret);
  const mfaSecretEncrypted = opts.mfaSecret ? encryptMfaSecret(opts.mfaSecret, localMfaEncryptionKey(opts.appEnv)) : null;
  await admin.query(
    `INSERT INTO "user" (id, email, password_hash, type, internal_role, mfa_enrolled, mfa_secret_encrypted)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, opts.email, passwordHash, opts.internalRole ? 'internal' : 'portal', opts.internalRole ?? null, mfaEnrolled, mfaSecretEncrypted],
  );
  if (opts.tenantId) {
    await admin.query(`INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1, $2, $3, 'portal_user')`, [
      randomUUID(),
      opts.tenantId,
      id,
    ]);
  }
  return id;
}

async function main() {
  const databaseUrl = arg('--database-url', process.env.DATABASE_URL ?? '');
  const appEnv = arg('--app-env', process.env.APP_ENV ?? 'development');
  if (!databaseUrl) throw new Error('--database-url (or DATABASE_URL) is required');

  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();

  try {
    // ── tenant + portal user ────────────────────────────────────────────
    const tenantId = randomUUID();
    const tenantSlug = `demo-tenant-${tenantId.slice(0, 8)}`;
    await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1, 'Demo Tenant', $2)`, [tenantId, tenantSlug]);

    const portalEmail = 'portal-demo@vyra.local';
    const portalUserId = await seedUser(admin, { email: portalEmail, tenantId, appEnv });

    // ── internal staff (Studio + Control), one canonical set ───────────
    const internalUserIds: Record<string, string> = {};
    const mfaSecrets: Record<string, string> = {};
    for (const role of INTERNAL_ROLES) {
      const email = `${role.toLowerCase().replace(/_/g, '-')}-demo@vyra.local`;
      // FF-23 — MFA is mandatory for ADMIN/SUPER_ADMIN; pre-enrol both with a
      // real TOTP secret (never a bypass — the login flow still challenges it).
      const needsMfa = role === 'ADMIN' || role === 'SUPER_ADMIN';
      const mfaSecret = needsMfa ? generateTotpSecret() : undefined;
      if (mfaSecret) mfaSecrets[role] = mfaSecret;
      internalUserIds[role] = await seedUser(admin, { email, internalRole: role, mfaSecret, appEnv });
    }

    // ── subscription / billing cycle / entitlement (P6) ─────────────────
    const commercial = await seedCommercialFixture(admin, tenantId, 'growth');
    await admin.query(
      `INSERT INTO usage_ledger_entry (id, tenant_id, cycle_id, entry_type, seconds, direction, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 180, 'debit', 'demo_seed', 'system')`,
      [randomUUID(), tenantId, commercial.cycleId],
    );

    // ── identity governance: owner, consent, Digital Twin, Voice Clone ──
    const identityOwnerId = randomUUID();
    await admin.query(`INSERT INTO identity_owner (id, tenant_id, full_name) VALUES ($1, $2, 'Demo Identity Owner')`, [
      identityOwnerId,
      tenantId,
    ]);
    const consentId = randomUUID();
    await admin.query(
      `INSERT INTO consent (id, tenant_id, identity_owner_id, scope, consent_version, evidence_ref, valid_from, granted_by)
       VALUES ($1, $2, $3, $4::jsonb, 1, 'demo-seed-evidence', now() - interval '1 day', $5)`,
      [consentId, tenantId, identityOwnerId, JSON.stringify({ allowedUses: ['marketing_video'] }), internalUserIds.OPERATIONS_MANAGER],
    );
    const capabilitySnapshotId = randomUUID();
    await admin.query(
      `INSERT INTO provider_capability_snapshot (id, provider_ref, capabilities)
       VALUES ($1, $2::jsonb, $3::jsonb)`,
      [capabilitySnapshotId, JSON.stringify({ vendor: 'mock', externalId: 'demo-provider' }), JSON.stringify([{ name: 'avatar-v', supported: true }])],
    );
    const digitalTwinId = randomUUID();
    await admin.query(
      `INSERT INTO digital_twin (id, tenant_id, provider_ref, engine, status, capability_snapshot_id, consent_id)
       VALUES ($1, $2, $3::jsonb, 'avatar-v', 'active', $4, $5)`,
      [digitalTwinId, tenantId, JSON.stringify({ vendor: 'mock', externalId: 'demo-twin' }), capabilitySnapshotId, consentId],
    );
    const voiceCloneId = randomUUID();
    await admin.query(
      `INSERT INTO voice_clone (id, tenant_id, provider_ref, kind, status, consent_id, verification_state)
       VALUES ($1, $2, $3::jsonb, 'INSTANT', 'ready', $4, 'not_required')`,
      [voiceCloneId, tenantId, JSON.stringify({ vendor: 'mock', externalId: 'demo-voice' }), consentId],
    );

    // ── social connection (for calendar/publishing screens) ─────────────
    const channelId = randomUUID();
    await admin.query(
      `INSERT INTO social_connection (id, tenant_id, platform, external_account_ref, scopes, access_token_ciphertext, status, token_expires_at)
       VALUES ($1, $2, 'instagram', 'demo_account', $3, $4, 'active', now() + interval '60 days')`,
      [channelId, tenantId, ['publish'], Buffer.from('demo-ciphertext-not-real')],
    );

    // ── content items across representative states ──────────────────────
    async function contentItem(state: string, objective: string, withScript: boolean, withMedia: boolean) {
      const requestId = randomUUID();
      await admin.query(
        `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
         VALUES ($1, $2, $3, 'instagram', $4)`,
        [requestId, tenantId, objective, portalUserId],
      );
      const itemId = randomUUID();
      let mediaAssetId: string | null = null;
      if (withMedia) {
        mediaAssetId = randomUUID();
        await admin.query(
          `INSERT INTO media_asset (id, tenant_id, kind, s3_key, bytes, duration_seconds, checksum)
           VALUES ($1, $2, 'video', $3, 1048576, 42, 'demo-checksum')`,
          [mediaAssetId, tenantId, `development/${tenantId}/video/${itemId}.mp4`],
        );
      }
      await admin.query(
        `INSERT INTO content_item (id, tenant_id, request_id, state, state_entered_at, media_asset_id)
         VALUES ($1, $2, $3, $4, now(), $5)`,
        [itemId, tenantId, requestId, state, mediaAssetId],
      );
      if (withScript) {
        const scriptId = randomUUID();
        await admin.query(
          `INSERT INTO script (id, tenant_id, content_item_id, version_number, body, word_count, estimated_duration_seconds, status)
           VALUES ($1, $2, $3, 1, $4, $5, $6, 'current')`,
          [scriptId, tenantId, itemId, `Demo script body for "${objective}".`, 6, 20],
        );
        await admin.query(`UPDATE content_item SET current_script_id = $1 WHERE id = $2`, [scriptId, itemId]);
      }
      return itemId;
    }

    await contentItem('REQUESTED', 'New product teaser', false, false);
    await contentItem('SCRIPT_REVIEW', 'Weekly tips reel', true, false);
    const readyItemId = await contentItem('READY', 'Launch announcement', true, true);
    const publishedItemId = await contentItem('PUBLISHED', 'Behind the scenes', true, true);

    // ── calendar: one scheduled, one published entry ─────────────────────
    await admin.query(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, mode, status)
       VALUES ($1, $2, $3, $4, now() + interval '2 days', 'manual', 'scheduled')`,
      [randomUUID(), tenantId, readyItemId, channelId],
    );
    const publishedPubId = randomUUID();
    await admin.query(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, mode, status, external_post_id)
       VALUES ($1, $2, $3, $4, now() - interval '3 days', 'manual', 'published', 'demo-external-post-id')`,
      [publishedPubId, tenantId, publishedItemId, channelId],
    );

    // ── performance snapshot for the published item ──────────────────────
    await admin.query(
      `INSERT INTO performance_snapshot
         (id, tenant_id, publication_id, platform, external_content_id, captured_at, captured_bucket, views, reach, likes, comments, shares, saves, raw_payload)
       VALUES ($1, $2, $3, 'instagram', 'demo-external-post-id', now(), '24h', 1200, 980, 140, 12, 8, 20, $4::jsonb)`,
      [randomUUID(), tenantId, publishedPubId, JSON.stringify({ source: 'demo-seed' })],
    );

    console.log('\n=== VYRA local demo seed complete ===\n');
    console.log(`Tenant:            Demo Tenant (${tenantSlug})`);
    console.log(`Portal login:      ${portalEmail} / ${DEMO_PASSWORD}`);
    console.log('Internal logins (all use the same password):');
    for (const role of INTERNAL_ROLES) {
      const mfaNote = mfaSecrets[role] ? `  TOTP secret: ${mfaSecrets[role]}` : '';
      console.log(`  ${role.padEnd(18)} ${role.toLowerCase().replace(/_/g, '-')}-demo@vyra.local${mfaNote}`);
    }
    console.log(`Password (all accounts): ${DEMO_PASSWORD}`);
    console.log('\nAll values above are local-demo-only, never real credentials.\n');
  } finally {
    await admin.end();
  }
}

main().catch((error) => {
  console.error('seed-local-demo failed:', error);
  process.exit(1);
});
