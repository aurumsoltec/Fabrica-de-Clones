import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type NotificationKind, type NotificationStatus, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';

interface NotificationRow {
  id: string;
  kind: NotificationKind;
  payload: Record<string, unknown>;
  status: NotificationStatus;
  sent_at: Date | null;
  created_at: Date;
}

export interface NotificationView {
  id: string;
  kind: NotificationKind;
  payload: Record<string, unknown>;
  status: NotificationStatus;
  sentAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  items: NotificationView[];
  nextCursor: string | null;
}

/**
 * `notifications` (module 20, `architecture.md` §4) — OQ-P16-02's read path.
 * `recipient_ref` scopes to the caller, not the whole tenant: MVP has one
 * portal user per tenant (`prd.md` §12.2), so this is equivalent today, but
 * scoping by the actual recipient is what stays correct if that MVP limit
 * ever lifts (`membership.ts`'s own doc comment).
 */
@Injectable()
export class NotificationsService {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async list(tenantId: string, recipientRef: string, options: { cursor: string | null; limit: number }): Promise<NotificationPage> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const conditions = ['tenant_id = $1', 'recipient_ref = $2'];
      const values: unknown[] = [tenantId, recipientRef];
      if (options.cursor) {
        const decoded = Buffer.from(options.cursor, 'base64url').toString('utf8');
        const [createdAt, id] = decoded.split('|');
        values.push(createdAt, id);
        conditions.push(`(created_at, id) < ($${values.length - 1}, $${values.length})`);
      }
      values.push(options.limit + 1);

      const result = await tx.client.query<NotificationRow>(
        `SELECT id, kind, payload, status, sent_at, created_at FROM notification
          WHERE ${conditions.join(' AND ')}
          ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, options.limit);
      const hasMore = result.rows.length > options.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null;

      return {
        items: rows.map(toView),
        nextCursor,
      };
    });
  }
}

function toView(r: NotificationRow): NotificationView {
  return {
    id: r.id,
    kind: r.kind,
    payload: r.payload,
    status: r.status,
    sentAt: r.sent_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
  };
}
