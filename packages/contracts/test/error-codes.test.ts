import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  ERROR_CODES,
  ERROR_CODE_STATUS,
  errorCodeSchema,
  isErrorCode,
  type ErrorCode,
} from '../src/errors/error-codes';

/**
 * P1.04 AC-2 — "The stable error codes of api-contracts.md §1.1 are declared
 * here and nowhere else."
 */

/** Transcribed verbatim from api-contracts.md §1.1. */
const CODES_FROM_ARCHITECTURE = [
  'unauthenticated',
  'forbidden',
  'not_found',
  'validation_failed',
  'conflict',
  'idempotency_key_reuse',
  'entitlement_exhausted',
  'consent_revoked',
  'capability_unsupported',
  'provider_unavailable',
  'rate_limited',
  'connection_invalid',
  'state_transition_not_allowed',
  'internal_error',
];

describe('error codes match api-contracts.md §1.1 (AC-2)', () => {
  it('declares exactly the stable set — no more, no fewer', () => {
    expect([...ERROR_CODES].sort()).toEqual([...CODES_FROM_ARCHITECTURE].sort());
  });

  it('is still in sync with the architecture document itself', () => {
    // Reads the canonical document so a code added to one and not the other is
    // caught, rather than trusting the transcription above.
    const doc = readFileSync(
      join(process.cwd(), 'docs', 'architecture', 'api-contracts.md'),
      'utf8',
    );
    const section = doc.slice(doc.indexOf('### 1.1 Error codes'));
    const body = section.slice(0, section.indexOf('## 2.'));
    for (const code of ERROR_CODES) {
      expect(body, `api-contracts.md §1.1 does not name "${code}"`).toContain(`\`${code}\``);
    }
  });

  it('maps every code to an HTTP status in the error range', () => {
    for (const code of ERROR_CODES) {
      const status = ERROR_CODE_STATUS[code];
      expect(status, `${code} has no status`).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThanOrEqual(599);
    }
    expect(Object.keys(ERROR_CODE_STATUS).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('parses a valid code and rejects an invented one', () => {
    expect(errorCodeSchema.parse('not_found')).toBe('not_found');
    expect(errorCodeSchema.safeParse('teapot').success).toBe(false);
  });

  it('narrows unknown input via isErrorCode (EX-P1-04a)', () => {
    const candidate: unknown = 'forbidden';
    expect(isErrorCode(candidate)).toBe(true);
    if (isErrorCode(candidate)) {
      const narrowed: ErrorCode = candidate;
      expect(narrowed).toBe('forbidden');
    }
    expect(isErrorCode('nope')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });
});

describe('error codes are declared nowhere else (AC-2)', () => {
  const SOURCE_ROOTS = ['apps', 'packages'];
  const DECLARATION_SITE = join('packages', 'contracts', 'src', 'errors', 'error-codes.ts');

  function sourceFiles(dir: string, out: string[] = []): string[] {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', 'test'].includes(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) sourceFiles(full, out);
      else if (/\.tsx?$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  it('no workspace redeclares the stable set as its own literal array', () => {
    const offenders: string[] = [];
    for (const root of SOURCE_ROOTS) {
      for (const file of sourceFiles(join(process.cwd(), root))) {
        if (file.endsWith(DECLARATION_SITE)) continue;
        const text = readFileSync(file, 'utf8');
        // A file that spells three or more stable codes as string literals is
        // rebuilding the set instead of importing it.
        const hits = ERROR_CODES.filter((c) => text.includes(`'${c}'`) || text.includes(`"${c}"`));
        if (hits.length >= 3) offenders.push(`${file} (${hits.join(', ')})`);
      }
    }
    expect(offenders, `these files redeclare error codes instead of importing them:\n${offenders.join('\n')}`).toEqual([]);
  });
});
