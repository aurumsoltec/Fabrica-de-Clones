import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkRunbookIndex } from '../../scripts/infra/lib/runbook-index.mjs';
import { OBSERVABILITY_MD_ALARMS } from '../../scripts/infra/lib/alarm-inventory.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

const temporary = [];
afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

/** Assembled at runtime, never as a literal — this fixture is deliberately secret-shaped (matching test/security/ff-19.test.mjs's own convention). */
function seedSecretRunbook() {
  const root = mkdtempSync(join(tmpdir(), 'vyra-runbook-secret-'));
  temporary.push(root);
  writeFileSync(join(root, 'index.json'), JSON.stringify([{ docRow: 'DLQ non-empty', severity: 'high', runbook: 'dlq.md', owner: 'on-call' }]));
  // 'x'/'*'/'.' repeats are placeholder-allowlisted by secret-scan.mjs itself
  // (ALLOWED_VALUES) — 'a' is not, matching ff-19.test.mjs's own fixtures.
  const assembledSecret = ['api_key', ' = "', 'a'.repeat(32), '"'].join('');
  writeFileSync(
    join(root, 'dlq.md'),
    ['# Runbook', '', '## Signal', 'x', '', '## Impact', 'x', '', '## Diagnosis', 'x', '', '## Safe remediation', assembledSecret, '', '## Rollback/escalation', 'x', '', '## Verification', 'x', ''].join('\n'),
  );
  return root;
}

describe('P16.03 AC-1 — every observability.md §4 alarm resolves to a runbook', () => {
  it('EX-P16-02 — a missing docRow (only DLQ present out of seventeen) fails', () => {
    const { ok, violations } = checkRunbookIndex(join(FIXTURES, 'runbook-index-missing'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('Queue oldest-message age'))).toBe(true);
  });

  it('a runbook missing required sections fails', () => {
    const { ok, violations } = checkRunbookIndex(join(FIXTURES, 'runbook-index-incomplete'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('Rollback'))).toBe(true);
  });

  it('AC-5 — a runbook containing a secret-shaped value fails', () => {
    const { ok, violations } = checkRunbookIndex(seedSecretRunbook());
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('looks like a committed secret'))).toBe(true);
  });

  it('the real docs/runbooks index is green', () => {
    const { ok, violations } = checkRunbookIndex(join(REPO_ROOT, 'docs', 'runbooks'));
    expect(ok, JSON.stringify(violations, null, 2)).toBe(true);
  });

  it('every observability.md §4 row is accounted for (17 rows)', () => {
    expect(OBSERVABILITY_MD_ALARMS).toHaveLength(17);
  });
});
