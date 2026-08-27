/**
 * Domain errors for the `digital-identity` module (module 4,
 * `architecture.md` §4).
 */

export class IdentityVersionOverlapError extends Error {
  constructor(element: string) {
    super(`An active version of "${element}" already exists; supersede it, do not overwrite it.`);
    this.name = 'IdentityVersionOverlapError';
  }
}

export class IdentityVersionNotFoundError extends Error {
  constructor() {
    super('identity_version not found.');
    this.name = 'IdentityVersionNotFoundError';
  }
}
