import type { PublishRequest, ProviderVendor } from '@vyra/contracts';
import type { SocialConnectionRow, SocialPlatform, TenantTransaction } from '@vyra/database';

/**
 * Builds the `PublishRequest` the `PublishingProvider` port expects
 * (P13.09 AC-1). `aiGenerated` is **always** `true` — social-publishing.md
 * §3.2: "all VYRA output is AI-generated" — never derived from the item,
 * never a caller-supplied flag (FF-15's request-builder assertion this
 * satisfies).
 */

export class PublishSourceNotFoundError extends Error {
  constructor(contentItemId: string) {
    super(`content_item ${contentItemId} has no current script or media asset to publish.`);
    this.name = 'PublishSourceNotFoundError';
  }
}

function vendorFor(platform: SocialPlatform): ProviderVendor {
  return platform === 'tiktok' ? 'tiktok' : 'meta';
}

export async function buildPublishRequest(
  tx: TenantTransaction,
  input: { contentItemId: string; publicationId: string; connection: SocialConnectionRow },
): Promise<PublishRequest> {
  const row = await tx.client.query<{ current_script_id: string | null; media_asset_id: string | null }>(
    `SELECT current_script_id, media_asset_id FROM content_item WHERE tenant_id = $1 AND id = $2`,
    [tx.tenantId, input.contentItemId],
  );
  const item = row.rows[0];
  if (!item?.current_script_id || !item.media_asset_id) throw new PublishSourceNotFoundError(input.contentItemId);

  const script = await tx.client.query<{ body: string }>(
    `SELECT body FROM script WHERE tenant_id = $1 AND id = $2`,
    [tx.tenantId, item.current_script_id],
  );
  const asset = await tx.client.query<{ s3_key: string }>(
    `SELECT s3_key FROM media_asset WHERE tenant_id = $1 AND id = $2`,
    [tx.tenantId, item.media_asset_id],
  );

  return {
    connection: { vendor: vendorFor(input.connection.platform), externalId: input.connection.externalAccountRef },
    asset: { vendor: 's3', externalId: asset.rows[0]!.s3_key },
    caption: (script.rows[0]?.body ?? '').slice(0, 2200),
    idempotencyKey: input.publicationId,
    aiGenerated: true,
  };
}
