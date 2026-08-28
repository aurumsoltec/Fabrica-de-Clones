# ADR-0036 — P15 dependency closure: additive v1 read/observability surfaces

**Status**: Accepted · **Authority**: owner decision, FASTTRACK P15 continuation session

## Context

P15 owns route, authorization and data binding for `apps/web` (epic-P15.md
§"Scope boundary"), consuming the contracts P1–P14 already fixed (NG4: "no
new API resource"). Building every P15 screen against the real, running
system surfaced a second class of gap beyond "contracted but not
implemented" (the P15 gap-closure phase this ADR follows): screens whose own
acceptance criteria require reading a domain object that already exists
(`script_version`, `consent`, `retrieval_trace`, the QA-eligible slice of
`content_item`, `digital_twin`/`voice_clone`, `provider_cost_entry`) but for
which **no read route was ever contracted at all** — not merely unimplemented.

Two further gaps are not read-only: `POST /studio/generation-attempts/{id}/
reconcile` has real logic, but it lives in `apps/worker-media`, unreachable
from `apps/api` under `architecture.md` §2.2's fixed per-process package
set; and `GET /control/provider-health`/`provider-balance` have no backing
data at all — no table, adapter or worker tracks it.

Closing these by NG4's literal original reading (never touch anything past
what P1–P14 explicitly contracted) would leave P15 permanently partial on
exactly the screens whose own story ACs require them. The owner's decision
below resolves that tension for this session.

## Decision

**P15 may add v1-additive routes over an already-existing domain/aggregate**,
strictly bounded:

1. The underlying resource/domain already exists (a real table, a real
   aggregate, a real application service) — this ADR authorizes *reading* or
   *thinly projecting* it, never inventing new product semantics.
2. The canonical screen already requires the read/action per its own,
   unchanged acceptance criteria — this is not scope expansion, it is
   satisfying scope P15 already owned.
3. No contracted route or acceptance criterion is removed or weakened.
4. A new internal read boundary (a "projection") is permitted only when
   strictly necessary to expose behavior the product already requires —
   never a second copy of an existing model.
5. No live/billable provider call is required for tests; `PROVIDER_MODE=mock`
   continues to gate every external call.
6. No financial semantics are invented silently — see the `contracted_revenue`
   decision below, added explicitly rather than inferred from anything.
7. Every new route still carries: an `api-contracts.md` entry, a
   `packages/contracts` schema, the real RBAC role from the acceptable set,
   `TenantContext`/RLS, a route-manifest entry, a class-6 authorization-matrix
   row, and RFC 9457 stable error codes — identical bar to every P1–P14 route.

### Gap enumeration and resolution

| Gap | Owning epic (conceptual) | Resolution |
|---|---|---|
| Script text/version/provenance unreadable | P8/P10 | `GET /content-items/{id}/script` — thin projection over `script_version` + `retrieval_trace` linkage already recorded by P10 |
| Consent record unreadable | P5 | `GET /consents/{id}` — thin projection over `consent`, identity-owner/SUPER_ADMIN scoped, no evidence/secret beyond what already exists |
| Retrieval trace unreadable | P9/P10 | `GET /studio/retrieval-traces/{id}` — thin projection over `retrieval_trace` + `knowledge_chunk`, tenant-filtered in SQL (FF-05) |
| QA queue is a depth counter, not an actionable per-item list | P8/P12 | `GET /studio/qa-queue` — a query over `content_item` filtered to QA-eligible states, tenant/operator-scoped |
| Studio queue lacks in-flight/DLQ depth | P7 | `QueueObservabilityPort` (packages/providers-style port): a real SQS-attributes adapter for production, a deterministic mock for tests — no live AWS in CI |
| Reconciliation only reachable from `apps/worker-media` | P7/P11 | The reconciliation command is extracted to `packages/database`'s `reconciliation.ts` (already the shared, package-set-legal home for `runReconciliationOnce`); `apps/worker-media` and `apps/api`'s new `POST .../reconcile` both call the same function — no duplicated logic |
| Requeue has no defined semantics | P8 | The workflow catalogue already has no state that means "operator forces a retry from BLOCKED/FAILED without changing the failure reason." None is invented as a new *product* behavior; `POST .../requeue` is wired to the **existing** T11c-equivalent recovery transition for its target state family (ingestion retry) and to T12's manual path where FAILED, i.e., the route is a dispatcher over already-declared transitions, not a new one |
| No route surfaces P13 calendar/publishing to Studio | P13 | `GET /studio/calendar`, thin projection, explicit tenantId, same shape as Portal's own `GET /calendar` |
| No route surfaces P14 performance to Studio | P14 | `GET /studio/performance`, thin projection, snapshot-only, zero provider call (FF-16 still applies) |
| Contribution (revenue − cost − infra) has no revenue figure | P6 | New, explicit, manual, optional field — see below |
| Provider health/balance has no data | P4/P11 | New, generic (non-vendor-specific-schema) `provider_operational_snapshot` table. `status` is derived from `PROVIDER_MODE` (`'mock'` \| `'unknown'`, never a fabricated `'healthy'`) because no `packages/providers` port exposes a per-vendor health-check capability yet — a disclosed limit, not a placeholder; `balance*` stays `NULL` + a reason for every provider, for the same reason. The two `GET` routes upsert-then-read on each call: the upsert is a local, zero-network DB write (reads config, never a vendor API), so "no provider call on screen open" still holds |
| Platform integrations vs tenant social connections conflated | P4/P13 | Two distinct read projections: `GET /control/integrations` (platform, `SecretResolver`/provider registry metadata, never plaintext) and the already-existing `GET /social-connections` (tenant) |
| Fixed test-harness ports collide with unrelated projects' containers on a shared machine | P2 (test infrastructure) | Ephemeral (OS-assigned, port 0) binding replaces every hardcoded `HOST_PORT` in `packages/database/test/support/ephemeral-postgres.ts` and its `test/support/ephemeral-postgres-pNN.ts` siblings; a regression test asserts no two harness instances can be assigned the same port and that a port already bound by an unrelated process cannot cause a collision |

### `contracted_revenue` — the one new commercial field

Per explicit owner instruction: VYRA ships with no payment gateway (ADR-0029
unchanged). To make "contribution" computable without inventing a figure:

- `billing_cycle.contracted_revenue_micros` — `bigint`, nullable, **manually
  entered by an ADMIN**, never inferred from `payment_status` or any other
  column.
- `billing_cycle.contracted_revenue_currency` — `text`, nullable, required
  together with the amount (both null or both set).
- Integer micros, matching `provider_cost_entry.amount_micros`'s existing
  convention (ADR — money is never a float anywhere in this schema).
- `GET /control/plans` (contribution view) computes contribution **only**
  when both a `contracted_revenue_micros` value and a provider-cost figure
  for the same cycle exist; otherwise the result is explicitly `unknown`,
  never a fabricated number, never a silent zero.
- `estimated` vs `provider_api`-sourced provider cost stay distinguished
  exactly as `provider_cost_entry.source` already models (GATE-COST01,
  RISK-14) — contribution is never computed by conflating the two.

## Alternatives rejected

- **Leave every gap disclosed, ship P15 partial** — rejected by explicit
  owner decision: the product must reach a state where every canonical
  screen genuinely works, not one that documents why it doesn't.
- **Invent a payment gateway or infer revenue from `payment_status`** —
  rejected: `payment_status` is a manual administrative fact about
  collection, not a price; treating it as a number would be exactly the
  "silently invented financial semantics" this ADR forbids.
- **Duplicate reconciliation logic into `apps/api`** — rejected: two
  implementations of the same recovery logic drift, and `architecture.md`
  §2.2 already provides a legal shared home (`packages/database`) for
  exactly this case.
- **A vendor-specific `provider_health` schema per integration** — rejected:
  the Control screen needs one generic shape across HeyGen/ElevenLabs/
  LLM/Meta/TikTok: a vendor-typed table would leak vendor shape into the
  domain (the same reasoning `packages/providers`' ports already apply).

### P15.15 — "acting on behalf of" verification (no code change required)

Audited every Studio/Control route that accepts a `tenantId` from the
request body/query rather than deriving it from the session, to confirm
none of them treats a client-supplied `tenantId` as *authority*:

- **Portal routes never accept a client-supplied `tenantId` at all.**
  `content.controller.ts`, `portal-governance.controller.ts` and every
  other Portal-facing controller resolve the tenant exclusively from
  `CurrentActor().tenantId`, which `current-actor.decorator.ts` reads
  from `ResolvedSession.session.tenantId` — populated server-side by
  `SessionService.resolveAndTouch` from the session token, never from
  request input.
- **Studio/Control routes accept an explicit `tenantId`** (`studio-ops.
  controller.ts`, `workflow.controller.ts`, `knowledge.controller.ts`,
  `control-commercial.controller.ts`) because these are internal-staff
  surfaces: the caller's own session has `tenantId: null` (an internal
  actor is not scoped to one tenant), and `tenantId` in the request names
  *which* tenant's already-RLS-isolated data the request touches — the
  same role a `contentItemId` path param plays, not a credential.
  **Authority** for the action is the RBAC role gate (`@Guard(
  authenticatedRoute([...]))`, `SessionGuard` fails closed with no
  metadata) that already ran before the handler body executes; the
  request can never widen access beyond the one `tenantId` named, and
  never escapes `withTenant`'s per-tenant RLS scope to `'platform'`.
- **Every mutation is audited under the real actor**, never the target
  tenant: `toTransitionActor()` records `actor.userId`/`actor.type`/
  `actor.roles`/`actor.tenantId` from the authenticated session, and
  this — not the request's `tenantId` — is what every `WorkflowEngine`
  transition persists as the transition's actor.
- **The UI's minimal "acting on behalf of" context already exists**:
  `apps/web/src/app/studio/clients/[id]/page.tsx` is the canonical
  per-tenant Studio context an operator navigates through, and every
  Studio form that names a target tenant (`retry-ingestion-form.tsx`,
  `qa-form.tsx`) does so explicitly, not from an inferred/ambient value.

No route was found where a client-supplied `tenantId` is used to grant a
role, bypass `@Guard`, or make an internal actor's own request appear to
originate from a different session. P15.15 is satisfied by the existing
architecture; this section records the audit rather than a code change.

## Consequences

- `api-contracts.md` gains the additive v1 routes enumerated above,
  each dated and attributed to this ADR in its own entry.
- `contracted_revenue_*` is the one new persisted fact this session adds to
  the commercial schema; every other closure is either a read projection
  over an existing table or a routing/dispatch layer over already-declared
  workflow transitions.
- `QueueObservabilityPort` and the shared reconciliation function are new
  internal package-set-legal boundaries, not new public product surface.
- Every closure remains reachable only under `PROVIDER_MODE=mock` in
  tests/CI; no live/billable call is introduced anywhere.
