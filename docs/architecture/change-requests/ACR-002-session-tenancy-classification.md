# ARCHITECTURE CHANGE REQUEST 002 — `session` fits no tenancy classification

- **Raised by**: Wave 2 execution, story `P2.04`
- **Status**: `ACCEPTED — applied 2026-08-26`
- **Raised on**: 2026-08-26
- **Blocks**: `P2.04`, and transitively `P2.05`, `P2.06`, `P2.07`, `P2.08`, `P2.10`
- **Does not block**: `P2.01`–`P2.03`, `P2.09`, `P2.11`, all of `P4`, all of `P18`

---

## The conflict

`database-schema.md` classifies every table into exactly one of three buckets:

| Bucket | Rule | Source |
|---|---|---|
| Platform-owned | no `tenant_id`, no RLS | §2 |
| Client-owned | `tenant_id NOT NULL`, RLS + FORCE + isolation policy | §2, `migrations.md` §2 |
| Nullable-`tenant_id` exception | nullable `tenant_id`, §2.1 OR-clause policy | §2.1 |

`session` matches **none** of them:

1. **Not platform-owned.** §2 enumerates the platform-owned tables explicitly —
   `tenant`, `user`, `plan`, `prompt_template`, `prompt_version`, `model_policy`,
   `provider_capability_snapshot`. `session` is absent, and §3.1 gives it a
   `tenant_id` column, which platform-owned tables by definition do not have.

2. **Not client-owned.** §3.1 specifies `session(id, user_id, tenant_id NULL, …)`.
   A client-owned table requires `tenant_id NOT NULL`.

3. **Not a sanctioned nullable exception.** §2.1 names `audit_record` and
   `provider_cost_entry` and states this is *"the **only** sanctioned deviation
   from the uniform policy"*. `fitness-functions.md` FF-01 reinforces it:
   *"Adding any other table to the allowlist **requires an ADR**."*

`P2.04` **AC-3** then requires: *"Nullable-`tenant_id` treatment for internal users
follows `database-schema.md` §2.1 exactly and each exception is annotated in the
schema."* Following §2.1 for `session` means adding a third table to the FF-01
allowlist — which §2.1 and FF-01 both say requires an ADR.

The nullable column is not incidental. It is load-bearing:

- a session exists **before** a tenant is selected (authenticate, then choose
  tenant), so `tenant_id` cannot be `NOT NULL` at insert time;
- internal/staff users have **no** membership at all, so their sessions never
  acquire a tenant (`user.type` distinguishes them, §3.1).

## Why this was not decided inside the story

Every resolution changes a canonical contract or a security boundary:

| Option | Why it is not a story-level decision |
|---|---|
| Add `session` to the FF-01 nullable allowlist with the §2.1 OR-clause policy | §2.1 and FF-01 both state this requires an ADR. It also widens the `vyra.scope='platform'` escape hatch to the session table, which is the table an attacker most wants to reach. |
| Reclassify `session` as platform-owned (drop `tenant_id`) | Contradicts §3.1, and loses the record of which tenant a session is acting for — which `P3` needs for authorization and which `architecture.md` §5 relies on. |
| Make `tenant_id NOT NULL` | Contradicts §3.1 and makes pre-tenant-selection and internal-staff sessions inexpressible. Breaks the login flow before `P3` is written. |
| Give `session` a bespoke policy keyed on `user_id` | Invents a fourth tenancy classification, which is exactly what §2.1's "only sanctioned deviation" language exists to prevent. |

`session` is also the table where a mistake is least recoverable: a leak there is
a session-takeover primitive across tenants (`RISK-07`, threat `T-04`).

## Recommendation (minimal)

Record an ADR — or an explicit §2.1 amendment — classifying `session` as a
**third sanctioned nullable-`tenant_id` table**, with a policy keyed on the
session's owning user rather than on `vyra.scope`:

```sql
ALTER TABLE session ENABLE ROW LEVEL SECURITY;
ALTER TABLE session FORCE ROW LEVEL SECURITY;
CREATE POLICY session_isolation ON session
  USING (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  );
```

and add `session` to the FF-01 allowlist alongside `audit_record` and
`provider_cost_entry`, with the same FORCE-RLS-and-policy assertion applied to it.

This is the smallest change that keeps §2.1 as the single deviation *mechanism*
while making the allowlist honest about its membership. It does not create a
fourth classification.

## Required to unblock

1. A decision recorded in `database-schema.md` §2.1 (and an ADR if the reviewers
   consider the tenancy taxonomy ADR-governed, which §2.1's own wording implies).
2. `fitness-functions.md` FF-01 allowlist updated to match.
3. `P2.04` implements `session` against the decided classification.
4. `P2.05` and `P2.08` pick it up automatically — both are written to enumerate
   the allowlist rather than hard-code two table names.

## Resolution

Accepted by the coordinator with the minimal recommendation. Applied:

1. `database-schema.md` §2 now names the nullable-`tenant_id` set explicitly, and
   §2.1 lists `session` as the third sanctioned exception with its rationale.
2. `fitness-functions.md` FF-01 allowlist updated to the three tables, retaining
   the "any other table requires an ADR" discipline.
3. `session` uses the §2.1 policy shape — no fourth taxonomy, and the change is
   additive.
4. FF-11 (append-only) deliberately still covers only `audit_record` and
   `provider_cost_entry`: `session` is mutable by design (revocation,
   `last_seen_at`), so append-only would be wrong for it.

`P2.04`–`P2.08` and `P2.10` are unblocked.

## Execution state at the time of raising

`P2.01`, `P2.02` and `P2.03` are complete and green. `P2.09` and `P2.11` do not
depend on `session` and proceed. `P4` and `P18` are entirely independent and
proceed. Only the `session`-dependent line of `P2` is stopped.
