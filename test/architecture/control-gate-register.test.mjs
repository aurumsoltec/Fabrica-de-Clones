/**
 * P23.02 AC-4 / ASM-P23-03 — the Control gate register
 * (`packages/ui/src/shell/sensitive-actions.ts`'s `GATE_REGISTER`) must match
 * `risks.md` §3's twelve external gates exactly: no gate invented, none
 * dropped, and every one rendered as `open` — the expected MVP state per
 * `implementation-sequencing.md` §Rules 4, not a defect list.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { GATE_REGISTER } from '../../packages/ui/src/shell/sensitive-actions.ts';

const RISKS_MD = readFileSync(join(process.cwd(), 'docs', 'architecture', 'risks.md'), 'utf8');

function gatesInRisksMd() {
  const rows = [...RISKS_MD.matchAll(/^\|\s*(GATE-[A-Z0-9]+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/gm)];
  return rows.map((m) => ({ gate: m[1], blocks: m[2], owner: m[3] }));
}

describe('GATE_REGISTER matches risks.md §3 exactly', () => {
  it('every gate in risks.md has a matching GATE_REGISTER entry with the same owner', () => {
    const documented = gatesInRisksMd();
    expect(documented.length).toBeGreaterThanOrEqual(12);
    for (const row of documented) {
      const entry = GATE_REGISTER.find((g) => g.gate === row.gate);
      expect(entry, `risks.md documents ${row.gate} but GATE_REGISTER has no matching entry`).toBeDefined();
      expect(entry.owner).toBe(row.owner);
    }
  });

  it('GATE_REGISTER carries no gate absent from risks.md', () => {
    const documentedIds = new Set(gatesInRisksMd().map((r) => r.gate));
    for (const entry of GATE_REGISTER) {
      expect(documentedIds.has(entry.gate), `GATE_REGISTER has ${entry.gate}, not documented in risks.md §3`).toBe(true);
    }
  });

  it('all twelve gates render open — the expected MVP state (implementation-sequencing.md §Rules 4), not a defect', () => {
    expect(GATE_REGISTER).toHaveLength(12);
    expect(GATE_REGISTER.every((g) => g.state === 'open')).toBe(true);
  });
});
