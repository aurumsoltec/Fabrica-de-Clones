/** Domain errors for `digital-twin` (module 5, `architecture.md` §4). */

export class TwinNotFoundError extends Error {
  constructor() {
    super('Digital Twin not found.');
    this.name = 'TwinNotFoundError';
  }
}

export class ConsentNotActiveError extends Error {
  constructor() {
    super('The referenced consent is not active.');
    this.name = 'ConsentNotActiveError';
  }
}

export class TwinAlreadyExistsForTenantError extends Error {
  constructor() {
    // prd.md §12.2 NG3 — one Digital Twin per client.
    super('This tenant already has a live Digital Twin.');
    this.name = 'TwinAlreadyExistsForTenantError';
  }
}

export class InvalidTwinTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Digital Twin cannot move from "${from}" to "${to}".`);
    this.name = 'InvalidTwinTransitionError';
  }
}
