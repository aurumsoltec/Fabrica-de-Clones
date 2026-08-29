import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAlarmInventory, OBSERVABILITY_MD_ALARMS } from '../../scripts/infra/lib/alarm-inventory.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P16.02 AC-1 — alarm inventory matches observability.md §4', () => {
  it('EX — a missing row fails (only DLQ non-empty defined out of seventeen)', () => {
    const { ok, violations } = checkAlarmInventory(join(FIXTURES, 'alarm-inventory-missing-row'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('Queue oldest-message age'))).toBe(true);
  });

  it('EX — an undocumented extra alarm row fails', () => {
    const { ok, violations } = checkAlarmInventory(join(FIXTURES, 'alarm-inventory-extra-row'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('An alarm nobody documented'))).toBe(true);
  });

  it('AC-4 — an alarm not routed through local.severity_topic fails', () => {
    const { ok, violations } = checkAlarmInventory(join(FIXTURES, 'alarm-inventory-no-routing'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('does not route through local.severity_topic'))).toBe(true);
  });

  it('declares exactly the seventeen observability.md §4 rows', () => {
    expect(OBSERVABILITY_MD_ALARMS).toHaveLength(17);
    expect(new Set(OBSERVABILITY_MD_ALARMS.map((a) => a.docRow)).size).toBe(17);
  });

  it('the real infra/modules/alarms module is green', () => {
    const { ok, violations } = checkAlarmInventory(join(REPO_ROOT, 'infra', 'modules', 'alarms'));
    expect(ok, JSON.stringify(violations, null, 2)).toBe(true);
  });
});
