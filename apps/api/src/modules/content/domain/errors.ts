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
