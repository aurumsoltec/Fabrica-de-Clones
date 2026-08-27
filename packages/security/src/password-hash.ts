import { hash, verify } from '@node-rs/argon2';

/**
 * `@node-rs/argon2` declares `Algorithm` as a TypeScript `const enum`, which
 * `isolatedModules` (this repo's tsconfig, required for per-file transpilation)
 * cannot reference across the package boundary. `Argon2id`'s numeric value
 * (`2`) is fixed by the native binding's own generated typings and is the only
 * algorithm this module ever requests — ADR-0005 permits no other.
 */
const ARGON2ID = 2;

/**
 * Argon2id credential storage — `security-architecture.md` §1, ADR-0005,
 * P3.01.
 *
 * "VYRA adopts `m=47104, t=1, p=1` and treats the parameters as configuration
 * so they can be raised over time." The parameters are never literals in this
 * module: every caller supplies an `Argon2Params` sourced from
 * `packages/config` (P3.01 AC-1).
 *
 * `@node-rs/argon2`'s encoded output is the PHC string format
 * (`$argon2id$v=19$m=...,t=...,p=...$salt$hash`), which is precisely P3.01
 * AC-2: "The hash column stores the parameters alongside the digest so
 * re-hashing on login is possible" — the parameters travel inside the stored
 * string itself, with no separate columns to keep in sync.
 */

export interface Argon2Params {
  /** Memory cost in KiB. OWASP floor: 47104 (46 MiB) at t=1, p=1. */
  memoryCostKib: number;
  /** Time cost (iterations). */
  timeCost: number;
  /** Degree of parallelism. */
  parallelism: number;
}

/** The minimum configuration OWASP names as acceptable (`security-architecture.md` §1). */
export const OWASP_MINIMUM_ARGON2_PARAMS: Argon2Params = {
  memoryCostKib: 47_104,
  timeCost: 1,
  parallelism: 1,
};

function toNativeOptions(params: Argon2Params) {
  return {
    algorithm: ARGON2ID,
    memoryCost: params.memoryCostKib,
    timeCost: params.timeCost,
    parallelism: params.parallelism,
  };
}

/**
 * Hash a plaintext password. The returned string is the only thing that may
 * ever be persisted (P3.01 AC-3 — no plaintext, no reversible field).
 */
export async function hashPassword(password: string, params: Argon2Params): Promise<string> {
  return hash(password, toNativeOptions(params));
}

/**
 * Constant-time-verified comparison against a stored Argon2id hash.
 *
 * `@node-rs/argon2`'s `verify` reads the algorithm and parameters from the
 * encoded string itself, so a hash produced under an older (lower) parameter
 * set still verifies correctly — which is exactly what makes transparent
 * re-hashing possible (EX-P3-01a).
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    // A malformed or foreign-format hash must fail closed, never throw into
    // the caller's control flow (which could become a timing or error-message
    // side channel).
    return false;
  }
}

/**
 * Parse the encoded parameters out of a stored hash, so a caller can decide
 * whether to re-hash on successful login (EX-P3-01a) without maintaining a
 * parallel parameters column.
 */
export function parseArgon2Params(storedHash: string): Argon2Params | null {
  const match = /\$argon2id\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(storedHash);
  if (!match) return null;
  const [, m, t, p] = match;
  return { memoryCostKib: Number(m), timeCost: Number(t), parallelism: Number(p) };
}

/**
 * `true` when `storedHash` was produced under weaker parameters than
 * `currentParams` — the transparent re-hash signal (EX-P3-01a, P3.01 AC-1/AC-2).
 */
export function needsRehash(storedHash: string, currentParams: Argon2Params): boolean {
  const used = parseArgon2Params(storedHash);
  if (!used) return true;
  return (
    used.memoryCostKib < currentParams.memoryCostKib ||
    used.timeCost < currentParams.timeCost ||
    used.parallelism < currentParams.parallelism
  );
}

/**
 * A fixed, valid Argon2id hash of a value nobody can supply, used to keep the
 * login path's timing profile similar when the account does not exist
 * (`security-architecture.md` §1.2: "uniform timing and identical responses
 * for unknown-user vs wrong-password"). Computed lazily and cached per
 * process: the parameters must match `currentParams` or the cost profile
 * itself would leak which branch ran.
 */
const dummyHashCache = new Map<string, Promise<string>>();

export function dummyHashFor(params: Argon2Params): Promise<string> {
  const key = `${params.memoryCostKib}:${params.timeCost}:${params.parallelism}`;
  let cached = dummyHashCache.get(key);
  if (!cached) {
    cached = hashPassword('vyra-timing-equalisation-placeholder', params);
    dummyHashCache.set(key, cached);
  }
  return cached;
}
