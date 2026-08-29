/**
 * P16.03 — "Every alarm in observability.md §4 resolves to a runbook
 * entry; an index test fails when an alarm has none." (AC-1)
 *
 * AC-5 — "No runbook contains a credential, provider API key or connection
 * string; they name the secret path in Secrets Manager." Reuses FF-19's own
 * detection rules (`scripts/fitness/lib/secret-scan.mjs`) rather than a
 * second, divergent pattern set.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { scanText } from '../../fitness/lib/secret-scan.mjs';
import { OBSERVABILITY_MD_ALARMS } from './alarm-inventory.mjs';

/** The seven named sections every runbook must carry (P16.03's own AC list). */
export const REQUIRED_SECTIONS = ['Signal', 'Impact', 'Diagnosis', 'remediation', 'Rollback', 'Verification'];

/**
 * @param {string} runbooksDir
 * @returns {{ ok: boolean, violations: string[] }}
 */
export function checkRunbookIndex(runbooksDir) {
  const violations = [];
  const indexPath = join(runbooksDir, 'index.json');

  if (!existsSync(indexPath)) {
    return { ok: false, violations: [`no index.json found at ${indexPath}`] };
  }

  const index = JSON.parse(readFileSync(indexPath, 'utf8'));
  const byDocRow = new Map(index.map((e) => [e.docRow, e]));

  for (const alarm of OBSERVABILITY_MD_ALARMS) {
    const entry = byDocRow.get(alarm.docRow);
    if (!entry) {
      violations.push(`observability.md §4 row "${alarm.docRow}" has no runbook index entry`);
      continue;
    }
    if (!entry.owner) {
      violations.push(`"${alarm.docRow}" runbook entry names no owner`);
    }

    const runbookPath = join(runbooksDir, entry.runbook);
    if (!existsSync(runbookPath)) {
      violations.push(`"${alarm.docRow}" points at "${entry.runbook}", which does not exist`);
      continue;
    }

    const content = readFileSync(runbookPath, 'utf8');

    for (const section of REQUIRED_SECTIONS) {
      if (!new RegExp(section, 'i').test(content)) {
        violations.push(`${entry.runbook}: missing a "${section}" section`);
      }
    }

    const findings = scanText(content);
    for (const finding of findings) {
      violations.push(`${entry.runbook}:${finding.line} looks like a committed secret (${finding.ruleId}) — name the Secrets Manager path instead`);
    }
  }

  return { ok: violations.length === 0, violations };
}
