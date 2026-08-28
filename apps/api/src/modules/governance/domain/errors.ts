/** Domain errors for `governance` (module 21, `architecture.md` §4). */

export class ConsentNotFoundError extends Error {
  constructor() {
    super('Consent not found.');
    this.name = 'ConsentNotFoundError';
  }
}

export class IdentityOwnerNotFoundError extends Error {
  constructor() {
    super('Identity owner not found.');
    this.name = 'IdentityOwnerNotFoundError';
  }
}

/** P5.02 AC-3, EX-P5-02a — the caller holds no `identity_owner_grant`. */
export class NotIdentityOwnerError extends Error {
  constructor() {
    super('Only the identity owner may perform this action.');
    this.name = 'NotIdentityOwnerError';
  }
}

/** FF-30 — the consent guard's own failure (I-GV1). */
export type ConsentGuardReason =
  | 'not_found'
  | 'not_yet_valid'
  | 'expired'
  | 'revoked'
  | 'scope_not_authorized'
  | 'prohibited_use';

export class ConsentInactiveError extends Error {
  constructor(reason: ConsentGuardReason) {
    super(`Consent does not cover the requested generation (${reason}); generation is blocked.`);
    this.name = 'ConsentInactiveError';
    this.reason = reason;
  }
  readonly reason: ConsentGuardReason;
}

/** FF-30 — the twin/voice half of the guard (P5.07 AC-4). */
export class GenerationBlockedError extends Error {
  constructor(public readonly reason: string) {
    super(`Generation is blocked: ${reason}.`);
    this.name = 'GenerationBlockedError';
  }
}
