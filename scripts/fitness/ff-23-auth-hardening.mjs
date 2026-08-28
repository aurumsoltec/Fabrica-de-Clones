#!/usr/bin/env node
/**
 * FF-23 — Authentication hardening is present.
 * fitness-functions.md FF-23 · security-architecture.md §1 · P3.10
 *
 * Static half of FF-23 — Argon2id parameters are caller-supplied, cookies are
 * hardened, lockout is wired to configuration, MFA is mandatory for
 * SUPER_ADMIN/ADMIN, and revocation/expiry are actually checked. The dynamic
 * half — a revoked session really is rejected on the next request, lockout
 * really triggers, MFA really blocks — is proven against real PostgreSQL by
 * apps/api/test/identity/*.integration.test.ts (class 13 / P3.10 AC-3 runs
 * this static half in the fitness-function stage established by P1.06;
 * `pnpm test:integration` covers the rest of the acceptance evidence).
 *
 * Usage: node scripts/fitness/ff-23-auth-hardening.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeAuthHardening } from './lib/auth-hardening.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = analyzeAuthHardening(ROOT);

console.log(`FF-23  checks=8  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-23 PASS — every authentication hardening control is present.');
  process.exit(0);
}

console.error('\nFF-23 FAIL — hardening control(s) missing:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
