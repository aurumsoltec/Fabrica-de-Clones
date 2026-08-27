import type { ErrorCode } from '@vyra/contracts';

/** `workflows-state-machines.md` §1 rule 5 — "no authorized actor match fails closed with 403." */
export class TransitionActorDeniedError extends Error {
  constructor(public readonly transitionId: string) {
    super(`transition "${transitionId}": actor is not authorized`);
    this.name = 'TransitionActorDeniedError';
  }
}

export class TransitionStateMismatchError extends Error {
  constructor(
    public readonly transitionId: string,
    public readonly actualState: string | null,
  ) {
    super(`transition "${transitionId}": item is in state "${actualState ?? '(none)'}", not an eligible "from" state`);
    this.name = 'TransitionStateMismatchError';
  }
}

/** Carries the guard's own stable `ErrorCode` (P8.08 AC-3) rather than a generic denial. */
export class TransitionPreconditionFailedError extends Error {
  constructor(
    public readonly transitionId: string,
    public readonly code: ErrorCode,
    public readonly reason: string,
  ) {
    super(`transition "${transitionId}" precondition failed: ${reason}`);
    this.name = 'TransitionPreconditionFailedError';
  }
}

export class TransitionNotFoundError extends Error {
  constructor(id: string) {
    super(`no transition declared with id "${id}"`);
    this.name = 'TransitionNotFoundError';
  }
}

export class ContentItemNotFoundError extends Error {
  constructor(id: string) {
    super(`content_item ${id} not found`);
    this.name = 'ContentItemNotFoundError';
  }
}
