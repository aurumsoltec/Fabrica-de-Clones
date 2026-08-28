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
