# ADR-0037 — P22 dependency closure: additive v1 read/observability surfaces for Studio

**Status**: Accepted · **Authority**: owner decision, FASTTRACK P22 session

## Context

`epic-P22.md` fixes NG1: "No new API resource; `api-contracts.md` §4 is
consumed as contracted." Building the eleven Studio experience stories
against the real, contracted surface surfaced the same class of gap
`ADR-0036` closed for P15: several stories' own, unchanged acceptance
criteria require reading (and in one case, editing) a domain object that
already exists — `script`, `content_request`, `digital_twin`, `voice_clone`,
`scheduled_publication`, `social_connection` — for which no Studio-side
route was ever contracted, or whose existing route is scoped narrower than
the story it backs (single-tenant only, or `OPERATIONS_MANAGER`-only where
`PUBLISHER` is the actual owning role).

Leaving these disclosed rather than closed would leave P22 exercising a
UI shell around data that either does not exist or cannot be reached by the
role that actually needs it. The owner's decision below resolves that
tension for this session, under the identical bar `ADR-0036` set.

## Decision

The same seven constraints `ADR-0036`'s decision fixed apply unchanged here
(existing domain only; the screen's own unchanged AC already requires it; no
contracted route or AC weakened; a new read boundary only when strictly
necessary; no live/billable provider call in tests; no invented financial or
product semantics; the full bar — contract entry, schema, real RBAC role,
`TenantContext`/RLS, route-manifest entry, RFC 9457 codes — on every route).

One extension: two of the additions below are cross-tenant **folds** over an
already-tenant-scoped route (`GET /studio/calendar`, `GET /studio/
performance`) rather than new endpoints — the same "fold one already-
authorized per-tenant query per known tenant" pattern `ADR-0036`'s
`queues()`/`qaQueue()` already established, extended to two routes that were
originally built single-tenant-only because their P15 stories never needed
the cross-tenant view `VYRA_PRODUCT_EXPERIENCE.md` §32.0 commits Distribution
and Performance to.

### Additions

| Gap | Resolution |
|---|---|
| No script edit surface | `PATCH /studio/content-items/{id}/script` — updates the *current* script version's `body` in place while the item's state permits authoring (`SCRIPTING`, `SCRIPT_REVIEW`, `REVISION_REQUESTED`); recomputes `word_count`/`estimated_duration_seconds` server-side (never client-asserted). Not a state transition (FF-06 is unaffected — `content_item.state` is untouched); a plain, audited content update over the already-existing `script` row, gated by the same states T04/T07 already put it in. `OPERATIONS_MANAGER` (the existing script read's own role; `CONTENT_STRATEGIST` has no `content-items` access to widen into). |
| No script version body in the version list | Not a new route: `GET /content-items/{id}/script` (Portal and Studio) already returns `revisions: ScriptRevisionSummary[]` (`ADR-0036`); `body` is added to that existing shape and its one backing query (`ContentRepository.listScriptVersions`), which already reads the same `script` row and simply never selected the column. No `author`/rejection-reason column exists on `script` (T06's "store feedback" persists to `domain_event`, not to the row) — the version rail states this as a disclosed gap rather than inferring one. |
| No cross-tenant queue-console job list | `GET /studio/generation-jobs` — thin projection over `content_item`, folded across tenants (the `queues()` pattern), restricted to the pipeline's in-flight/blocked/failed state family. Legality of the next action is computed **server-side** from `state` + `blocked_reason_code` against the transition table (never inferred client-side) — this is the route AE3/FF-32's no-rerender assertion is verified against. |
| `GET /studio/calendar` is single-tenant-only and `OPERATIONS_MANAGER`-only | `tenantId` becomes optional (folds cross-tenant, one entry per tenant, when absent — same pattern as above); guard widened to include `PUBLISHER`, the role that actually owns Distribution. Each cross-tenant entry carries its own `tenantId`. Serves both the calendar (`P22.08`) and the publishing board's four lanes, which are exactly `scheduled_publication.status` (`P22.07`) — no separate `/studio/publications` route is added; the same projection already carries `status`, `mode`, `externalPostId`, and now `lastErrorClass` (an existing, previously unselected `scheduled_publication` column). |
| `GET /studio/performance` is single-tenant-only | Same fold; `tenantId` optional, guard unchanged (`OPERATIONS_MANAGER` — Performance's own manifest entry already includes the full Studio role set, but the read stays the operations-facing route it already was). |
| No Studio-side schedule/cancel dispatcher | `POST /studio/content-items/{id}/schedule` and `DELETE /studio/scheduled-publications/{id}`, explicit `tenantId`, `PUBLISHER`/`OPERATIONS_MANAGER`. Both call the **exact same** `WorkflowEngine.trigger('T17', …)`/`PgPublicationRepository.cancel` the Portal route already uses — T17's own actor predicate already authorizes `PUBLISHER` (`t17-t23.ts`), so this is a dispatcher over an already-declared transition, not a new one, identical in kind to `ADR-0036`'s `requeue`. |
| No connection-health read for Studio | `GET /studio/social-connections?tenantId=` — calls the existing `SocialConnectionsService.list`, the same projection `GET /social-connections` already returns (never a token value, `FF-10` unaffected). `OPERATIONS_MANAGER`, `PUBLISHER`. |
| No request list for Studio | `GET /studio/content-requests?tenantId=` — thin projection over `content_request`. `OPERATIONS_MANAGER`. |
| No identity-asset list for Studio | `GET /studio/digital-twins?tenantId=`, `GET /studio/voice-clones?tenantId=` — thin projections over `digital_twin`/`voice_clone`. `OPERATIONS_MANAGER`. |

### Explicitly not closed

- **Tenant-wide consent state** (`P22.09` AC-2): only `GET /consents/{id}`
  exists (identity-owner-scoped, needs a known consent id); no
  `GET /studio/consents?tenantId=` list exists. The client header does not
  show a consent state, and generation actions are not disabled on it —
  stating this absence rather than guessing a status this screen cannot
  actually read.
- **Twin/voice revocation** (`P22.09` AC-6): no application-service method
  exists yet to propagate a revocation (`ConsentService` has no `revoke`).
  Building that propagation correctly is domain work this ADR's "thin
  projection/dispatcher only" bound does not cover — P22 renders the
  destructive-pattern UI wired to a `disabledReason` ("not yet available")
  rather than fabricating a revoke that does not actually propagate.
- **QA claim/release locking** (`P22.06` AC-6): no `claimed_by`/`claimed_at`
  column exists on any QA-eligible row, and adding one is a schema change
  beyond a read projection. Disclosed as a gap; the QA workspace still
  renders queue age and the verdict flow in full.
- **QA media playback** (`P22.06` AC-1): no Studio-side signed-URL route
  exists for `media_asset` (`POST /media-assets/{id}/download-url` derives
  tenant from the Portal session, `api-contracts.md` §3.4); the verdict flow
  itself does not depend on in-app playback and is fully real without it.
- **Studio-side knowledge upload** (`P22.04` AC-3): `api-contracts.md` §3.6's
  upload routes derive tenant from the Portal session; no internal-role
  variant is contracted. The knowledge screen renders the upload action
  disabled with the reason rather than duplicating the presigned-upload
  flow for an internal actor.
- **Per-source chunk previews/coverage/history** (`P22.04` AC-4): no read
  exists over `knowledge_chunk` scoped to one source (the only chunk read
  is per-query, via the retrieval trace). Disclosed rather than fabricated.
- **Calendar drag-to-schedule/reschedule interaction** (`P22.08` AC-4,
  AC-5): the Studio-side `POST .../schedule` dispatcher this ADR adds
  covers scheduling a `READY` item once; there is no modelled "move an
  already-`SCHEDULED` item to a new date" transition (T17 fires once from
  `READY`, and no schedule-update route or transition exists) — the
  calendar renders real, cross-tenant, gate-aware data but does not wire
  `P19.08`'s drag primitive or a bulk-scheduling flow in this pass.
- **The `md` degraded mode** (`P22.11` AC-5): `ResponsiveShellGate` (P20.06)
  currently renders Studio's full content unchanged at `md`, not the
  read-plus-single-object-action degraded list §22.1 describes; only the
  binary refuse-below-`md` / full-render-at-`md`-and-above behavior is
  wired. Disclosed rather than silently claimed done.
- **DLQ message-level contents** (`P22.05` AC-5): `queue.
  getAllQueueDepthMetrics` already exposes DLQ *depth*; per-message content
  would require a new `ReceiveMessage`-based read path. The console renders
  depth/severity and the redrive-runbook link; message bodies are out of
  scope here.

## Consequences

`api-contracts.md` §4 gains the routes above, each attributed to this ADR.
No new table is introduced. Every closure remains reachable only under
`PROVIDER_MODE=mock` in tests/CI, and every mutation continues to write an
audit record under the real actor, never the target tenant (`ADR-0036`'s
P15.15 audit note applies unchanged).
