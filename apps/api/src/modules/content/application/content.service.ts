import { Inject, Injectable } from '@nestjs/common';
import {
  ContentItemNotFoundError,
  ContentRequestNotFoundError,
  ScriptLockHeldError,
  ScriptNotEditableError,
  ScriptNotFoundError,
} from '../domain/errors';
import {
  CONTENT_UNIT_OF_WORK,
  type ContentItemRecord,
  type ContentRequestRecord,
  type ContentUnitOfWork,
  type GenerationAttemptSummary,
  type Page,
  type ScriptDetail,
  type ScriptLock,
  type ScriptSummary,
} from '../domain/ports';

/** ADR-0037 (P22.02) — `T04`/`T07`'s own authoring window: a script exists and has not yet been accepted (`workflows-state-machines.md` §2.1). */
const SCRIPT_AUTHORING_STATES: ReadonlySet<string> = new Set(['SCRIPTING', 'SCRIPT_REVIEW', 'REVISION_REQUESTED']);

/**
 * `content` (module 8) — the read side of the content aggregates for the
 * portal's `GET /content-requests`, `GET /content-items` routes
 * (`api-contracts.md` §3.1/§3.2). No write path: `content_request` creation
 * is T01, which writes it inside `workflow`'s own transaction so it is
 * atomic with the `ContentItem` it creates alongside
 * (`workflows-state-machines.md` T01: "create ContentRequest + ContentItem")
 * — see `workflow/domain/ports.ts`'s `ContentRequestWriteRepository` doc
 * comment for why that write does not go through this module.
 */
@Injectable()
export class ContentService {
  constructor(@Inject(CONTENT_UNIT_OF_WORK) private readonly uow: ContentUnitOfWork) {}

  async getRequest(tenantId: string, id: string): Promise<ContentRequestRecord> {
    const record = await this.uow.run(tenantId, (repos) => repos.requests.findById(tenantId, id));
    if (!record) throw new ContentRequestNotFoundError(id);
    return record;
  }

  async listRequests(
    tenantId: string,
    params: { cursor: string | null; limit: number },
  ): Promise<Page<ContentRequestRecord>> {
    return this.uow.run(tenantId, (repos) => repos.requests.list(tenantId, params));
  }

  async getItem(tenantId: string, id: string): Promise<ContentItemRecord> {
    const record = await this.uow.run(tenantId, (repos) => repos.items.findById(tenantId, id));
    if (!record) throw new ContentItemNotFoundError(id);
    return record;
  }

  async listItems(
    tenantId: string,
    params: { cursor: string | null; limit: number; state?: string; campaignId?: string; channel?: string },
  ): Promise<Page<ContentItemRecord>> {
    return this.uow.run(tenantId, (repos) =>
      repos.items.list(tenantId, params as Parameters<typeof repos.items.list>[1]),
    );
  }

  async listScriptVersions(tenantId: string, contentItemId: string): Promise<ScriptSummary[]> {
    return this.uow.run(tenantId, (repos) => repos.items.listScriptVersions(tenantId, contentItemId));
  }

  async listGenerationAttempts(tenantId: string, contentItemId: string): Promise<GenerationAttemptSummary[]> {
    return this.uow.run(tenantId, (repos) => repos.items.listGenerationAttempts(tenantId, contentItemId));
  }

  /** ADR-0036 — `GET /content-items/{id}/script` (P15.06). */
  async getCurrentScript(tenantId: string, contentItemId: string): Promise<ScriptDetail> {
    const script = await this.uow.run(tenantId, (repos) => repos.items.findCurrentScript(tenantId, contentItemId));
    if (!script) throw new ScriptNotFoundError(contentItemId);
    return script;
  }

  /**
   * ADR-0037 (P22.02 AC-2, AC-3) — in-place edit of the current script's
   * `body`. `wordCount`/`estimatedDurationSeconds` are always recomputed
   * here from `newBody` and the caller-supplied speaking pace — never
   * accepted from the request (AC-3's runtime estimate would otherwise be
   * trivially spoofable). Editable only in the authoring window; anything
   * else (already `SCRIPT_APPROVED` onward, or no script yet) refuses.
   */
  async updateScriptBody(
    tenantId: string,
    contentItemId: string,
    newBody: string,
    wordsPerMinute: number,
    actor: { userId: string; type: 'portal' | 'internal' },
    correlationId: string | null,
  ): Promise<ScriptDetail> {
    return this.uow.run(tenantId, async (repos) => {
      const item = await repos.items.findById(tenantId, contentItemId);
      if (!item) throw new ContentItemNotFoundError(contentItemId);
      if (!SCRIPT_AUTHORING_STATES.has(item.state)) throw new ScriptNotEditableError(contentItemId, item.state);

      const wordCount = newBody.split(/\s+/).filter(Boolean).length;
      const estimatedDurationSeconds = Math.round((wordCount / wordsPerMinute) * 60);
      const updated = await repos.items.updateCurrentScriptBody(tenantId, contentItemId, newBody, wordCount, estimatedDurationSeconds);
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'script_body_edited',
        subjectId: contentItemId,
        correlationId,
        metadata: { scriptId: updated.id, versionNumber: updated.versionNumber, wordCount },
      });
      return updated;
    });
  }

  /** ADR-0037 (P22.02 AC-6) — read-only lock state, for the workspace to decide whether to render editable or read-only. */
  async getScriptLock(tenantId: string, contentItemId: string): Promise<ScriptLock> {
    const lock = await this.uow.run(tenantId, (repos) => repos.items.getScriptLock(tenantId, contentItemId));
    if (!lock) throw new ContentItemNotFoundError(contentItemId);
    return lock;
  }

  /**
   * Acquires the lock if free, or is a no-op if already held by this same
   * actor (re-opening the workspace never self-blocks) — refuses with
   * `ScriptLockHeldError` when a *different* operator holds it, naming who.
   */
  async acquireScriptLock(
    tenantId: string,
    contentItemId: string,
    actor: { userId: string; type: 'portal' | 'internal' },
    correlationId: string | null,
  ): Promise<ScriptLock> {
    return this.uow.run(tenantId, async (repos) => {
      const existing = await repos.items.getScriptLock(tenantId, contentItemId);
      if (!existing) throw new ContentItemNotFoundError(contentItemId);
      if (existing.lockedBy && existing.lockedBy !== actor.userId) {
        throw new ScriptLockHeldError(contentItemId, existing.lockedBy);
      }
      if (existing.lockedBy === actor.userId) return existing; // already mine
      const updated = await repos.items.setScriptLock(tenantId, contentItemId, actor.userId);
      await repos.audit.write({
        tenantId, actorUserId: actor.userId, actorType: actor.type,
        action: 'script_lock_acquired', subjectId: contentItemId, correlationId, metadata: {},
      });
      return updated;
    });
  }

  /** ASM-P22-03 — force-transfers the lock regardless of who holds it; always audited, naming the previous holder. */
  async takeOverScriptLock(
    tenantId: string,
    contentItemId: string,
    actor: { userId: string; type: 'portal' | 'internal' },
    correlationId: string | null,
  ): Promise<ScriptLock> {
    return this.uow.run(tenantId, async (repos) => {
      const existing = await repos.items.getScriptLock(tenantId, contentItemId);
      if (!existing) throw new ContentItemNotFoundError(contentItemId);
      const updated = await repos.items.setScriptLock(tenantId, contentItemId, actor.userId);
      await repos.audit.write({
        tenantId, actorUserId: actor.userId, actorType: actor.type,
        action: 'script_lock_taken_over', subjectId: contentItemId, correlationId,
        metadata: { previousHolder: existing.lockedBy },
      });
      return updated;
    });
  }

  /** Only the current holder may release explicitly; releasing an already-unlocked item is a no-op. */
  async releaseScriptLock(
    tenantId: string,
    contentItemId: string,
    actor: { userId: string; type: 'portal' | 'internal' },
    correlationId: string | null,
  ): Promise<void> {
    await this.uow.run(tenantId, async (repos) => {
      const existing = await repos.items.getScriptLock(tenantId, contentItemId);
      if (!existing) throw new ContentItemNotFoundError(contentItemId);
      if (!existing.lockedBy) return;
      if (existing.lockedBy !== actor.userId) throw new ScriptLockHeldError(contentItemId, existing.lockedBy);
      await repos.items.setScriptLock(tenantId, contentItemId, null);
      await repos.audit.write({
        tenantId, actorUserId: actor.userId, actorType: actor.type,
        action: 'script_lock_released', subjectId: contentItemId, correlationId, metadata: {},
      });
    });
  }

  /** P15.06 AC-3 — "the screen states that approval was applied by policy." */
  async getScriptApprovalMode(tenantId: string): Promise<'MANUAL' | 'AUTO'> {
    const policy = await this.uow.run(tenantId, (repos) => repos.approvalPolicy.get());
    return policy.scriptApprovalMode;
  }

  /** P15.07 AC-4 — "the screen states that client acceptance was applied by policy." */
  async getVideoApprovalMode(tenantId: string): Promise<'MANUAL' | 'AUTO'> {
    const policy = await this.uow.run(tenantId, (repos) => repos.approvalPolicy.get());
    return policy.videoApprovalMode;
  }
}
