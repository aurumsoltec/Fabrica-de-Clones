/**
 * `content` (module 8) domain errors — `architecture.md` §4.
 */

export class ContentRequestNotFoundError extends Error {
  constructor(id: string) {
    super(`content_request ${id} not found`);
    this.name = 'ContentRequestNotFoundError';
  }
}

export class ContentItemNotFoundError extends Error {
  constructor(id: string) {
    super(`content_item ${id} not found`);
    this.name = 'ContentItemNotFoundError';
  }
}

/** ADR-0036 — `GET /content-items/{id}/script`: the item has no `current_script_id` yet (still in `BRIEFING` or earlier). */
export class ScriptNotFoundError extends Error {
  constructor(contentItemId: string) {
    super(`content_item ${contentItemId} has no current script`);
    this.name = 'ScriptNotFoundError';
  }
}

/** ADR-0037 (P22.02) — `PATCH /studio/content-items/{id}/script` outside the authoring window (`SCRIPTING`, `SCRIPT_REVIEW`, `REVISION_REQUESTED`). */
export class ScriptNotEditableError extends Error {
  constructor(
    public readonly contentItemId: string,
    public readonly state: string,
  ) {
    super(`content_item ${contentItemId} is in ${state}, which does not permit script authoring`);
    this.name = 'ScriptNotEditableError';
  }
}

/** ADR-0037 (P22.02 AC-6) — the single-writer script lock is held by a different operator; only "Take over" (an explicit, audited action) may cross it. */
export class ScriptLockHeldError extends Error {
  constructor(
    public readonly contentItemId: string,
    public readonly heldBy: string,
  ) {
    super(`content_item ${contentItemId}'s script lock is held by ${heldBy}`);
    this.name = 'ScriptLockHeldError';
  }
}
