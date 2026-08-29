# Runbook — Secret scan finding

- **Alarm**: `observability.md` §4 "Secret scan finding" (any, **critical**)
- **Owner/action**: security owner

## Signal

`security.secret_scan_finding.count` (P16.01) > 0 — published by the CI
`security/static` stage when `FF-19` (`gitleaks` + the content-scan
fallback, `scripts/fitness/lib/secret-scan.mjs`) finds a committed secret.

## Impact

A credential-shaped value reached version control. **Assume it is real and
compromised the moment it is committed** — `FF-19`'s own doc note:
"Rotate any real credential that was committed: removing the commit does
not un-leak it." Git history retains the value even if a later commit
removes it.

## Diagnosis

1. Identify the finding's file/line and commit from the CI job output —
   `FF-19`'s scanner redacts the value itself in its own report, so the
   report is safe to share in an incident channel.
2. Determine which vendor/system the credential belongs to.

## Safe remediation

1. **Rotate the credential at its source immediately** — do not wait to
   finish investigating; assume compromise first, confirm scope after.
2. Update the corresponding Secrets Manager value at
   `/vyra/<environment>/<KEY_NAME>` (`infra/modules/secrets/secrets.json`
   names every key this project provisions).
3. Remove the committed value from the branch (a new commit deleting it is
   sufficient for going-forward hygiene; it does **not** remove it from
   history — a history rewrite is a separate, higher-risk decision requiring
   explicit sign-off, never a routine part of this runbook).
4. Confirm no other reference to the same value exists elsewhere in the
   repository (`FF-19`'s own tracked-file scan covers this on the next CI
   run).

## Rollback/escalation

- Always escalate to the security owner regardless of how the finding is
  resolved — a leaked credential is reportable regardless of whether it was
  ever exploited.
- If the credential could plausibly have been used before rotation, treat
  it as a security incident requiring the standard incident process, not
  only this runbook.

## Verification

- `security.secret_scan_finding.count` returns to 0 on the next CI run.
- The rotated credential's old value no longer authenticates against the
  vendor (confirmed via a deliberate failed-auth test with the old value,
  performed by the security owner, never logged).
- No credential value appears anywhere in the incident record — only the
  Secrets Manager path that was rotated and the commit/file that leaked it.
