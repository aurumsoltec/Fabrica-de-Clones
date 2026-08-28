/**
 * FF-33 — "VYRA QA cannot be skipped by a client approval setting."
 * fitness-functions.md FF-33 · workflows-state-machines.md §2.5, ADR-0033 · P12.05
 *
 * "(c) static check: the T13 guard does not read the client-approval
 *  policy — grep the transition implementation for the approval-policy
 *  symbol and expect no match. Fails when: ... the QA guard references the
 *  client approval policy."
 *
 * Extracts T13's own declaration block (bounded by the next `const T14`)
 * from `t13-t16.ts` and checks it for any of the symbols the *client*
 * approval-policy path uses (`scriptApprovalActorAllowed`,
 * `videoApprovalActorAllowed`, `tenant_approval_policy`, `approvalMode`,
 * `script_approval_mode`, `video_approval_mode`) — T13 is `QA_REVIEWER`-only
 * and `HUMAN_REQUIRED`, and must never branch on any of them.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const T13_FILE = 'apps/api/src/modules/workflow/application/t13-t16.ts';

const FORBIDDEN_SYMBOLS = [
  'scriptApprovalActorAllowed',
  'videoApprovalActorAllowed',
  'tenant_approval_policy',
  'approvalMode',
  'script_approval_mode',
  'video_approval_mode',
  'checkApprovalPolicy',
];

export function checkQaNotSkippable(root) {
  const violations = [];
  const filePath = join(root, T13_FILE);
  let text;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return [{ rule: 'file-not-found', file: T13_FILE, message: `${T13_FILE} not found — FF-33 cannot verify T13's guard.` }];
  }

  const start = text.indexOf('const T13:');
  const end = text.indexOf('const T14:');
  if (start === -1 || end === -1 || end <= start) {
    return [{
      rule: 'declaration-not-found', file: T13_FILE,
      message: `${T13_FILE} — could not isolate T13's declaration block (expected "const T13:" ... "const T14:").`,
    }];
  }
  const block = text.slice(start, end);

  for (const symbol of FORBIDDEN_SYMBOLS) {
    const index = block.indexOf(symbol);
    if (index === -1) continue;
    const line = text.slice(0, start + index).split('\n').length;
    violations.push({
      rule: 'qa-guard-reads-approval-policy',
      file: T13_FILE,
      line,
      message:
        `${T13_FILE}:${line} — T13's own declaration references "${symbol}", a client-approval-policy symbol. ` +
        `workflows-state-machines.md §2.5 / ADR-0033: VYRA QA (T13) is HUMAN_REQUIRED and must never read the ` +
        `client's MANUAL/AUTO approval policy.`,
    });
  }
  return violations;
}
