import { randomUUID } from 'node:crypto';
import { getSubscription, isSubscriptionActiveState, type TenantTransaction } from '@vyra/database';
import type { ErrorCode } from '@vyra/contracts';
import { scriptApprovalActorAllowed } from './approval-actor';
import { assertTransitionDeclarationComplete, fail, ok, type TransitionDeclaration } from './transition-types';

/**
 * T01-T07 — request to script review (P8.04). `workflows-state-machines.md`
 * §2.2. Every effect reaches the database only through `ctx.repos` — never a
 * `Pg*` repository directly (`application/` may not import `infrastructure/`,
 * `architecture.md` §4.2).
 */

/** Every precondition failure below resolves to one of these — a typo'd code fails to compile. */
const ENTITLEMENT_EXHAUSTED: ErrorCode = 'entitlement_exhausted';
const CONSENT_REVOKED: ErrorCode = 'consent_revoked';
const NOT_FOUND: ErrorCode = 'not_found';
const VALIDATION_FAILED: ErrorCode = 'validation_failed';
const CONFLICT: ErrorCode = 'conflict';

export interface T01Input {
  objective: string;
  channel: string;
  subject?: string;
  campaignId?: string;
  references?: string[];
  guidance?: string;
  format?: string;
  priority?: string;
  desiredDate?: string;
  requestedBy: string;
  /** T01's "I" column is literally the `Idempotency-Key` header — passed through, not computed. */
  idempotencyKeyHeader: string;
}

// T02 has no input beyond the target item — its effect only enqueues the
// briefing job (P10's job, out of scope here per NG1); nothing is persisted.
export type T02Input = Record<string, never>;

export interface T03Input {
  /** The briefing P10 already persisted — T03's precondition checks it exists, never creates it. */
  briefingId: string;
}

export interface T04Input {
  /** The script version P10 already persisted — T04's effect "presents" it, never creates it. */
  scriptId: string;
  outputValidatorPassed: boolean;
}

export interface T05Input {
  scriptId: string;
  /**
   * Required (and checked) only for a `system` actor — "AUTO and
   * brand-compliance passed." Brand compliance itself is P10.06 (out of
   * scope here, P8.09); this is the precondition the future check feeds.
   */
  brandCompliancePassed?: boolean;
}

export interface T06Input {
  scriptId: string;
  reason: string;
}

export interface T07Input {
  newScriptBody: string;
  wordCount: number;
  estimatedDurationSeconds: number;
}

async function checkSubscriptionActive(tx: TenantTransaction): Promise<boolean> {
  const result = await tx.client.query<{ id: string }>(
    'SELECT id FROM subscription WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
    [tx.tenantId],
  );
  const id = result.rows[0]?.id;
  if (!id) return false;
  const subscription = await getSubscription(tx, id);
  return subscription !== null && isSubscriptionActiveState(subscription);
}

/** Tenant-wide "some active consent exists" — direct read, same idiom as `digital-twin`'s `isConsentActive`. */
async function checkAnyConsentActive(tx: TenantTransaction): Promise<boolean> {
  const result = await tx.client.query<{ active: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM consent
        WHERE tenant_id = $1 AND revoked_at IS NULL AND valid_from <= now()
          AND (valid_until IS NULL OR valid_until > now())
     ) AS active`,
    [tx.tenantId],
  );
  return result.rows[0]?.active === true;
}

const T01: TransitionDeclaration<T01Input> = {
  id: 'T01',
  from: null,
  to: 'REQUESTED',
  actor: (actor) =>
    actor.kind === 'user' && (actor.roles.includes('portal_user') || actor.roles.includes('CONTENT_STRATEGIST')),
  precondition: async (ctx) => {
    if (!(await checkSubscriptionActive(ctx.tx))) return fail(ENTITLEMENT_EXHAUSTED, 'subscription is not active');
    if (!(await checkAnyConsentActive(ctx.tx))) return fail(CONSENT_REVOKED, 'no active consent on file for this tenant');
    return ok();
  },
  effect: async (ctx) => {
    const requestId = randomUUID();
    await ctx.repos.contentRequests.insert({
      id: requestId,
      tenantId: ctx.tx.tenantId,
      objective: ctx.input.objective,
      subject: ctx.input.subject ?? null,
      channel: ctx.input.channel,
      campaignId: ctx.input.campaignId ?? null,
      references: ctx.input.references ?? [],
      guidance: ctx.input.guidance ?? null,
      format: ctx.input.format ?? null,
      priority: ctx.input.priority ?? null,
      desiredDate: ctx.input.desiredDate ?? null,
      requestedBy: ctx.input.requestedBy,
    });
    const item = await ctx.repos.items.insert({ id: randomUUID(), tenantId: ctx.tx.tenantId, requestId });
    return { item, data: { requestId } };
  },
  events: (ctx, result) => [
    {
      type: 'ContentRequested',
      payload: {
        requestId: result.data!.requestId as string,
        contentItemId: result.item.id,
        objective: ctx.input.objective,
        channel: ctx.input.channel,
      },
    },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'action', description: 'delete the created ContentItem (and its ContentRequest)' },
  idempotencyKey: (input) => `idempotency-key:${input.idempotencyKeyHeader}`,
};

const T02: TransitionDeclaration<T02Input> = {
  id: 'T02',
  from: ['REQUESTED'],
  to: 'BRIEFING',
  actor: (actor) => actor.kind === 'system',
  precondition: async () => ok(), // "request valid" — enforced at T01's own creation.
  effect: async (ctx) => {
    // "enqueue briefing job" — P10's briefing generator is the eventual
    // consumer (NG1/NG2); no queue exists yet, so this is the state
    // transition alone, exactly as T01's own "create" effect writes state
    // with no further side channel.
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'BRIEFING' });
    return { item };
  },
  events: () => [],
  retry: { kind: 'exponential-backoff', maxAttempts: 3, baseMs: 1000 },
  compensation: { kind: 'transition', to: 'FAILED', description: 'move to FAILED' },
  idempotencyKey: (_input, item) => `${item!.id}+briefing`,
};

const T03: TransitionDeclaration<T03Input> = {
  id: 'T03',
  from: ['BRIEFING'],
  to: 'SCRIPTING',
  actor: (actor) => actor.kind === 'system',
  precondition: async (ctx) => {
    // "briefing persisted" — P10 already wrote this row; T03 only checks it exists.
    const briefing = await ctx.repos.generation.findBriefing(ctx.tx.tenantId, ctx.input.briefingId);
    return briefing ? ok() : fail(NOT_FOUND, 'briefing not persisted');
  },
  effect: async (ctx) => {
    // "enqueue script job" — same shape as T02: state transition only.
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'SCRIPTING' });
    return { item };
  },
  events: (ctx) => [
    {
      type: 'BriefingGenerated',
      payload: { requestId: ctx.item!.requestId, briefingId: ctx.input.briefingId, contentItemId: ctx.item!.id },
    },
  ],
  retry: { kind: 'fixed', maxAttempts: 3 },
  compensation: { kind: 'transition', to: 'FAILED', description: 'move to FAILED' },
  idempotencyKey: (input) => input.briefingId,
};

const T04: TransitionDeclaration<T04Input> = {
  id: 'T04',
  from: ['SCRIPTING'],
  to: 'SCRIPT_REVIEW',
  actor: (actor) => actor.kind === 'system',
  precondition: async (ctx) => {
    // "script v_n persisted" — P10 already wrote it; T04 only checks it exists.
    const script = await ctx.repos.generation.findScript(ctx.tx.tenantId, ctx.input.scriptId);
    if (!script) return fail(NOT_FOUND, 'script not persisted');
    // AC-3 — the OutputValidator itself arrives in P10.04; the precondition exists now.
    if (!ctx.input.outputValidatorPassed) return fail(VALIDATION_FAILED, 'OutputValidator did not pass');
    return ok();
  },
  effect: async (ctx) => {
    // "present script" — sets the item's current script reference; creates nothing.
    const script = await ctx.repos.generation.findScript(ctx.tx.tenantId, ctx.input.scriptId);
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
      state: 'SCRIPT_REVIEW',
      currentScriptId: ctx.input.scriptId,
    });
    return { item, data: { versionNumber: script?.versionNumber ?? 0 } };
  },
  events: (ctx, result) => [
    {
      type: 'ScriptGenerated',
      payload: { contentItemId: ctx.item!.id, scriptId: ctx.input.scriptId, versionNumber: result.data!.versionNumber },
    },
  ],
  retry: { kind: 'fixed', maxAttempts: 3 },
  compensation: { kind: 'transition', to: 'FAILED', description: 'move to FAILED' },
  idempotencyKey: (input) => input.scriptId,
};

const T05: TransitionDeclaration<T05Input> = {
  id: 'T05',
  from: ['SCRIPT_REVIEW'],
  to: 'SCRIPT_APPROVED',
  // "portal user; or system when policy = AUTO and brand-compliance passed" (P8.09).
  actor: (actor, ctx) => scriptApprovalActorAllowed(actor, ctx.tx),
  precondition: async (ctx) => {
    const script = await ctx.repos.generation.findScript(ctx.tx.tenantId, ctx.input.scriptId);
    if (!script || script.status !== 'current') return fail(CONFLICT, 'script is not the current version');
    // G-4 — AUTO never skips brand-compliance: a system actor must carry a passed check.
    if (ctx.actor.kind === 'system' && ctx.input.brandCompliancePassed !== true) {
      return fail(VALIDATION_FAILED, 'AUTO script approval requires brand compliance to have passed');
    }
    return ok();
  },
  effect: async (ctx) => {
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'SCRIPT_APPROVED' });
    return { item };
  },
  events: (ctx) => [
    {
      type: 'ScriptApproved',
      payload: {
        contentItemId: ctx.item!.id,
        scriptId: ctx.input.scriptId,
        approvedBy: ctx.actor.kind === 'system' ? 'system' : 'portal_user',
      },
    },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'transition', to: 'SCRIPT_REVIEW', description: 'revert to SCRIPT_REVIEW' },
  idempotencyKey: (input) => `${input.scriptId}+approve`,
};

const T06: TransitionDeclaration<T06Input> = {
  id: 'T06',
  from: ['SCRIPT_REVIEW'],
  to: 'REVISION_REQUESTED',
  actor: (actor) => actor.kind === 'user' && actor.roles.includes('portal_user'),
  precondition: async (ctx) => (ctx.input.reason.trim().length > 0 ? ok() : fail(VALIDATION_FAILED, 'reason is required')),
  effect: async (ctx) => {
    await ctx.repos.generation.supersedeScript(ctx.tx.tenantId, ctx.input.scriptId, 'rejected');
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'REVISION_REQUESTED' });
    return { item };
  },
  events: (ctx) => [
    { type: 'ScriptRejected', payload: { contentItemId: ctx.item!.id, scriptId: ctx.input.scriptId, reason: ctx.input.reason } },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'n/a' },
  idempotencyKey: (input) => `${input.scriptId}+reject`,
};

function buildT07(maxScriptRevisions: number): TransitionDeclaration<T07Input> {
  return {
    id: 'T07',
    from: ['REVISION_REQUESTED'],
    to: 'SCRIPTING',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const revisions = await ctx.repos.generation.countScriptVersions(ctx.tx.tenantId, ctx.item!.id);
      if (revisions >= maxScriptRevisions) {
        return fail(CONFLICT, `revision count ${revisions} has reached maxScriptRevisions (${maxScriptRevisions})`);
      }
      return ok();
    },
    effect: async (ctx) => {
      const revisions = await ctx.repos.generation.countScriptVersions(ctx.tx.tenantId, ctx.item!.id);

      // AC-4 — blocks rather than looping once the limit is exceeded. The
      // precondition already denies a *new* T07 trigger past the limit; this
      // is the defence-in-depth branch for a race between the check above
      // and this effect (two concurrent T07s past the threshold together).
      if (revisions >= maxScriptRevisions) {
        const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
          state: 'BLOCKED',
          blockedReasonCode: 'script_revision_limit_exceeded',
        });
        return { item };
      }

      const version = revisions + 1;
      const script = await ctx.repos.generation.insertScript({
        id: randomUUID(),
        tenantId: ctx.tx.tenantId,
        contentItemId: ctx.item!.id,
        versionNumber: version,
        body: ctx.input.newScriptBody,
        wordCount: ctx.input.wordCount,
        estimatedDurationSeconds: ctx.input.estimatedDurationSeconds,
      });
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
        state: 'SCRIPTING',
        currentScriptId: script.id,
      });
      return { item };
    },
    events: () => [],
    retry: { kind: 'fixed', maxAttempts: 3 },
    compensation: { kind: 'transition', to: 'BLOCKED', description: 'move to BLOCKED(script_revision_limit_exceeded)' },
    idempotencyKey: (_input, item) => `${item!.id}+revision`,
  };
}

export interface BuildT01ToT07Options {
  maxScriptRevisions: number;
}

export function buildT01ToT07(options: BuildT01ToT07Options): TransitionDeclaration<unknown>[] {
  return [
    assertTransitionDeclarationComplete(T01),
    assertTransitionDeclarationComplete(T02),
    assertTransitionDeclarationComplete(T03),
    assertTransitionDeclarationComplete(T04),
    assertTransitionDeclarationComplete(T05),
    assertTransitionDeclarationComplete(T06),
    assertTransitionDeclarationComplete(buildT07(options.maxScriptRevisions)),
  ] as TransitionDeclaration<unknown>[];
}
