import { Inject, Injectable } from '@nestjs/common';
import { ContentItemNotFoundError, ContentRequestNotFoundError, ScriptNotFoundError } from '../domain/errors';
import {
  CONTENT_UNIT_OF_WORK,
  type ContentItemRecord,
  type ContentRequestRecord,
  type ContentUnitOfWork,
  type GenerationAttemptSummary,
  type Page,
  type ScriptDetail,
  type ScriptSummary,
} from '../domain/ports';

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
