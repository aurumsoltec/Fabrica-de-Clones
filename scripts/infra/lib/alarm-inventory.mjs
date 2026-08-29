/**
 * P16.02 — "Every row in observability.md §4 exists as an alarm with its
 * stated condition, window and severity; an inventory test compares the
 * defined set against the table." (AC-1)
 *
 * `observability.md` §4's seventeen rows, verbatim, with the severity the
 * table states — the single source of truth this check compares
 * `infra/modules/alarms`'s `DocRow`/`Severity` tags against.
 */
import { scanDirectory } from './hcl-scan.mjs';

export const OBSERVABILITY_MD_ALARMS = [
  { docRow: 'DLQ non-empty', severity: 'high' },
  { docRow: 'Queue oldest-message age', severity: 'high' },
  { docRow: 'API 5xx rate', severity: 'high' },
  { docRow: 'API P95 latency', severity: 'medium' },
  { docRow: 'Compute CPU/memory', severity: 'medium' },
  { docRow: 'RDS CPU / connections', severity: 'medium' },
  { docRow: 'Disk', severity: 'medium' },
  { docRow: 'Provider breaker open', severity: 'high' },
  { docRow: 'Provider auth error', severity: 'critical' },
  { docRow: 'Provider low balance', severity: 'high' },
  { docRow: 'Consent revocation propagation failed', severity: 'critical' },
  { docRow: 'Render stuck in RENDERING', severity: 'high' },
  { docRow: 'Ingestion failed after retry budget', severity: 'high' },
  { docRow: 'Committed generation without ingested asset', severity: 'high' },
  { docRow: 'QA queue oldest item age', severity: 'medium' },
  { docRow: 'Usage commit constraint violation rate', severity: 'high' },
  { docRow: 'Secret scan finding', severity: 'critical' },
];

const ALARM_RESOURCE_TYPES = /^aws_cloudwatch_metric_alarm$|^aws_cloudwatch_composite_alarm$/;

function extractTag(body, tag) {
  const re = new RegExp(`${tag}\\s*=\\s*"([^"]*)"`);
  return body.match(re)?.[1] ?? null;
}

/**
 * @param {string} alarmsModuleDir
 * @returns {{ ok: boolean, violations: string[], defined: Array<{docRow: string, severity: string}> }}
 */
export function checkAlarmInventory(alarmsModuleDir) {
  const blocks = scanDirectory(alarmsModuleDir).filter((b) => b.kind === 'resource' && ALARM_RESOURCE_TYPES.test(b.type));

  const defined = [];
  const violations = [];

  for (const block of blocks) {
    const docRow = extractTag(block.body, 'DocRow');
    const severity = extractTag(block.body, 'Severity');
    if (!docRow) {
      violations.push(`${block.file}: resource "${block.type}" "${block.name}" carries no DocRow tag`);
      continue;
    }
    if (!severity) {
      violations.push(`${block.file}: resource "${block.type}" "${block.name}" (DocRow "${docRow}") carries no Severity tag`);
      continue;
    }
    defined.push({ docRow, severity });

    // AC-4 — critical severity must route through a distinct target, not
    // only carry a distinct label; every alarm's actions must reference the
    // severity-appropriate topic local, which the module keys by severity.
    if (!/local\.severity_topic\[/.test(block.body) && !/local\.severity_topic\./.test(block.body)) {
      violations.push(`${block.file}: resource "${block.type}" "${block.name}" (DocRow "${docRow}") does not route through local.severity_topic`);
    }
  }

  const definedRows = new Map();
  for (const d of defined) {
    if (!definedRows.has(d.docRow)) definedRows.set(d.docRow, new Set());
    definedRows.get(d.docRow).add(d.severity);
  }

  for (const expected of OBSERVABILITY_MD_ALARMS) {
    const severities = definedRows.get(expected.docRow);
    if (!severities) {
      violations.push(`observability.md §4 row "${expected.docRow}" has no defined alarm`);
      continue;
    }
    if (!severities.has(expected.severity)) {
      violations.push(
        `observability.md §4 row "${expected.docRow}" expects severity "${expected.severity}", found ${[...severities].join(', ')}`,
      );
    }
  }

  const expectedRowNames = new Set(OBSERVABILITY_MD_ALARMS.map((a) => a.docRow));
  for (const docRow of definedRows.keys()) {
    if (!expectedRowNames.has(docRow)) {
      violations.push(`"${docRow}" is defined but is not a row in observability.md §4 — no extra alarm rows are permitted`);
    }
  }

  return { ok: violations.length === 0, violations, defined };
}
