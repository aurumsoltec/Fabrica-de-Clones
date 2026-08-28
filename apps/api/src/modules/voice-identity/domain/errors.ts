/** Domain errors for `voice-identity` (module 6, `architecture.md` §4). */

export class VoiceCloneNotFoundError extends Error {
  constructor() {
    super('Voice Clone not found.');
    this.name = 'VoiceCloneNotFoundError';
  }
}

export class ConsentNotActiveError extends Error {
  constructor() {
    super('The referenced consent is not active.');
    this.name = 'ConsentNotActiveError';
  }
}

export class InvalidVoiceCloneTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Voice Clone cannot move from "${from}" to "${to}".`);
    this.name = 'InvalidVoiceCloneTransitionError';
  }
}

/**
 * FF-12 / I-VC1 — thrown when a caller (never a real code path in this
 * module; see `domain/clone-state-mapper.ts`) tries to mark a clone
 * ready or verified without a provider verification result behind it.
 */
export class VerificationNotConfirmedError extends Error {
  constructor() {
    super('The provider has not confirmed verification; this clone cannot be marked ready.');
    this.name = 'VerificationNotConfirmedError';
  }
}
