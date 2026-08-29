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

### Final closure pass (post-owner-review)

The nine gaps below were reopened by the owner after this ADR's first pass
declared P22 "11/11 touched" while carrying disclosed debt forward — the
owner's decision was that P24 audits a finished experience, not a decision
about which known gaps to tolerate. Each is now genuinely closed, not
re-disclosed:

| Former gap | Resolution |
|---|---|
| Tenant-wide consent state (`P22.09` AC-2) | `GET /studio/consents?tenantId=` (`ConsentService.listForTenant`). Client header states active/inactive/none; twin/voice provisioning forms disable with the reason when inactive (`FF-30`). |
| Twin/voice revocation (`P22.09` AC-6) | The propagation service already existed (`RevocationService.revoke`, `POST /control/consents/{id}/revoke`, SUPER_ADMIN + MFA) — the prior pass's own audit had missed it. The Control > Governance > Security revoke form now surfaces the per-target (consent/twin/voice) propagation result instead of discarding it. |
| QA claim/release locking (`P22.06` AC-6) | `content_item.qa_claimed_by`/`qa_claimed_at` (migration 0031); `POST .../qa-claim`, `.../qa-release`, both audited; auto-released on verdict submission. |
| QA media playback (`P22.06` AC-1/AC-8) | `GET /studio/content-items/{id}/media/signed-url?tenantId=` (Studio dispatcher over the existing signed-URL issuance); the QA workspace plays it through `MediaPlayer` (P19.05) with AI disclosure, keyboard shortcuts and expiry refresh, never a public bucket URL. |
| Studio-side knowledge upload (`P22.04` AC-3) | `POST /studio/knowledge-sources/upload-url` and `POST /studio/knowledge-sources`, explicit `tenantId`, over the same presigned-PUT + register contract P9/P15 already established. No parsing in the browser or a second pipeline — P9's ingestion worker is unchanged. |
| Per-source chunk previews/coverage/history (`P22.04` AC-4) | `GET /studio/knowledge-sources/{id}/chunks?tenantId=` returns the chunk preview, total count, and (new) `processingHistory` from `knowledge_source_status_history` (migration 0032, an append-only log alongside `updateSourceStatus`'s existing write). |
| Calendar drag-to-schedule/reschedule and bulk scheduling (`P22.08` AC-4/AC-5) | `PATCH /studio/scheduled-publications/{id}` (reschedule; only a still-`scheduled` row may move) wired to `P19.08`'s drag-as-intent primitive in `MonthGrid`, full keyboard equivalent, revert-on-refusal. Bulk scheduling reads the new cross-tenant `GET /studio/unscheduled-items`, states item/client counts before executing, and loops the existing single-item schedule dispatcher with a per-tenant channel picker. |
| The `md` degraded mode (`P22.11` AC-5) | `StudioDegradedProvider`/`useStudioDegraded` (a plain context, not a new P20 primitive) wired into `SurfaceShell`: Studio/Control at exactly `md` render a stated banner and drop multi-select/bulk actions (`JobGrid`, the calendar's bulk-scheduling rail) in favour of single-object actions and a flat `AgendaList`. |
| DLQ message-level contents (`P22.05` AC-5) | `queue.peekDlqMessages` (real `ReceiveMessage` read) backs `GET /studio/queues/{queue}/dlq`; the console's `DlqDetail` drawer shows attempts, age, error class and correlation id per message — `bodyRedacted: true` always stated explicitly, never a raw payload, secret or token. |

Closing these also surfaced further AC-level gaps beyond the original
nine, found only by rereading each story's ACs individually rather than
trusting the "touched" report. All below are now closed too:

- **Single-writer script lock** (`P22.02` AC-6): `content_item.script_locked_by`/`script_locked_at` (migration 0033); `POST .../script/lock`, `.../take-over` (audited, names the previous holder), `.../release`. Opening a script auto-acquires the lock if free or already held by the same operator; otherwise the workspace renders read-only with the holder named.
- **Rejected script version's own reason** (`P22.03` AC-1): T06 required a non-empty reason and emitted it only transiently in `ScriptRejected`'s event payload — `script.rejection_reason` (migration 0034) persists it; the version rail shows it beside the rejected version.
- **Request grid and briefing drawer** (`P22.09` AC-3): replaced the two disconnected flat lists with one `P19.03` `DataGrid` + drawer, joining `GET /studio/content-items`'s state and `GET /studio/content-requests`'s full briefing fields by `requestId` (both already existed; never merged). A `FAILED` row states plainly that no legal retry transition exists for T02/T03's exhausted-retry terminus, rather than offering one that would always be refused.
- **A fabricated "requeue" action on genuinely `FAILED` jobs** (`P22.05`): `legalActionsFor` claimed `'requeue'` was legal for any `FAILED` state, but `POST .../requeue` only ever dispatches T11c (`from: ['BLOCKED']`) and refuses a bare `FAILED` item — a control that would always 400. Corrected to offer no action, matching G-5.
- **Client detail tabs** (`P22.09` AC-1): Overview / Configuration / Identity / Knowledge / Content / Audit, over a new `GET /studio/audit?tenantId=` (single-tenant, RLS-scoped — `GET /control/audit` is SUPER_ADMIN-only and platform-scoped, unreachable from Studio's own OPERATIONS_MANAGER) and the new identity version timeline / capability list below.
- **Identity version timeline and capability list** (`P22.09` AC-4): `digital-identity`'s module comment had said it would "gain a controller when a later epic needs one" — `GET /studio/identity-versions?tenantId=` is that controller. `GET /studio/digital-twins` now also resolves each twin's stored capability snapshot and revocation-propagation state (both already computed by the service, never surfaced).
- **QA timestamp annotations** (`P22.06` AC-4/AC-5): `MediaPlayer`'s own `onAnnotate`/`annotations` props were never wired; marks are now keyboard-addable, listed beside the player, and travel with the verdict either way (T14/fail previously discarded everything but `reason`).
- **QA L-workspace layout** (`P22.06` AC-1): restructured into the three §32.11 regions (queue rail / player / checklist-and-verdict), the same `data-layout="L-workspace"` semantic-marker convention `P22.02`'s script workspace already established.
- **Publishing board glow-live indicator and elapsed time** (`P22.07` AC-2): `LiveRegion`/`LiveIndicator` (P18.05, built but never wired into the app before this pass) now marks the first `publishing`-status entry per lane.

### Final zero-gap closure pass (post-second-owner-review)

Three more items the previous pass had left disclosed are now genuinely
closed, following the same bar:

- **Which script version a generation derived from** (`P22.03` AC-5):
  `generation_attempt.script_version_id` (migration 0035) — T08 persists it
  from its own already-present input (`ctx.input.scriptVersionId`); T09 (a
  video attempt has no direct script-version input) re-reads the triggering
  voice attempt and carries its value forward. `GET /studio/content-items/
  {id}/generation-attempts` (new, `OPERATIONS_MANAGER`) projects
  `scriptVersionNumber`/`mediaAssetId` per attempt (joining `script` and
  `asset_ingestion`, both already existing); the version rail marks each
  version with the generation(s) it produced. Proven end-to-end by
  integration assertions on both T08's and T09's own attempt rows, not
  merely by the read route existing.
- **Cursor-paginated cross-tenant performance table** (`P22.10` AC-5): `GET
  /studio/performance`'s cross-tenant fold now paginates the *tenant list*
  itself (the same base64url `(created_at, id)` cursor contract every other
  paginated Studio route already uses), returning `pageTenantIds` alongside
  `nextCursor` so the explicit-zero-row guarantee (AC-4) holds per page
  rather than only across the full unpaginated tenant set.
- **QA checklist and per-item confirmation** (`P22.06` AC-3, first half):
  `qa_checklist_item` (migration 0036) is a tenant-configured, generic
  checklist — no catalog is fixed in the product; a tenant with none
  configured triggers no gate at all. `GET /studio/qa-checklist` reads it;
  `POST /studio/content-items/{id}/qa` refuses server-side
  (`assertChecklistConfirmed`) unless every active item carries an explicit
  `confirmed: true` answer — a client that skips the checklist UI entirely
  still cannot submit. This closes the AC's "confirm each item, not the
  form as a whole" requirement in full. The second half — actual
  `AI_ASSISTED` suggestion *content* — remains open below, for a reason
  distinct from a missing wire.

### Explicitly not closed (genuinely out of this pass's authority)

These remain open. None is a thin-read/dispatcher gap this ADR's bound
covers — each requires either inventing undecided product semantics,
instrumenting a different epic's pipeline with real provider-facing risk,
overriding a standing architecture decision made in a different ADR, or
waiting on an external, real-world fact this team does not control. Each
is classified precisely below rather than left as an ambiguous "partial":

- **Client configuration tab** (`P22.09` AC-1, "Configuration"):
  `database-schema.md` §3.2's own `client(profile jsonb, positioning jsonb,
  prohibited_topics text[])` has no migration creating the table and no
  service or route anywhere in the codebase. Its internal shape (what
  "profile"/"positioning" actually contain) is an undecided product
  question, not a missing Studio wire — the tab states this plainly rather
  than rendering an empty shell that implies the data exists.
- **`AI_ASSISTED` suggestion content** (`P22.06` AC-3, second half —
  **DEPENDENCY ON ADR-0033**): the checklist *structure* and its per-item,
  server-enforced confirmation gate are closed (above). What remains is the
  AI actually analysing the media/script and producing a suggested answer
  per item — this is QA automation, and `ADR-0033` explicitly refuses
  building QA automation at MVP (the story's own "Out of scope" section
  says the same). This is not a missing wire or a missing field; it is a
  standing architecture decision this pass has no authority to override.
  `QaChecklistItemRef.aiSuggested` is reserved and the rendering/confirm
  path is real and tested (`qa-form.dom.test.tsx`), so a future suggestion
  source needs no further UI change — but no such source may be built
  under this ADR.
- **Per-span knowledge-provenance "term marks"** (`P22.02` AC-4, `P22.04`
  AC-5 — **DEPENDENCY ON P10**): the editor schema already carries a `term`
  mark with `entityId`/`label` attributes
  (`packages/ui/src/editor/schema.ts`) capable of holding exactly this
  link — no schema change is needed on the Studio side. The precise
  missing field is the *value* to put in `entityId`: which `knowledge_chunk`
  backs a specific span of the generated script text. No table anywhere
  records that association — `retrieval_trace.chunk_ids` is a flat,
  unordered array for the whole query, with no span offsets. Producing a
  real per-span value requires the P10 generation call itself to emit
  citation markers (e.g. inline references in its own output) that the
  parsing step turns into `term` marks when constructing `script.body` —
  that capture must happen where the text is generated, and inventing it
  post-hoc from the whole-trace chunk list would be guessing, not
  attribution (explicitly refused: no fabricated citation). This *could* be
  added as a purely additive extension with no new semantics on the Studio
  side — reusing the mark's existing attributes needs zero schema or
  contract change here — but the producing half is P10's, not P22's, so it
  is out of this pass's authority. The existing whole-script "view
  knowledge used" link is the honest approximation kept.
- **DLQ redrive runbook link** (`P22.05` AC-5 — **DEPENDENCY ON P16**):
  `P16.03` (the runbook-writing story) has not been started — no runbook
  document exists anywhere in the repository to link to. The DLQ detail
  drawer this pass adds (attempts/age/error class/correlation) already
  carries far more operational value than a link would; the console still
  names the runbook by story id in text, never inventing a page.
- **Last-reconciliation-time stamp** (`P22.05` AC-7 — **DEPENDENCY ON
  P7.07**): depends on `P7.07` (scheduled reconciliation loops), which has
  not been built — no loop, no last-run timestamp exists to read. The
  console's own "no provider call" statement remains accurate; it cannot
  state a time nothing produces yet.
- **GATE-MT01/GATE-MT02-specific connection states** (`P22.07` AC-6 —
  **EXTERNAL GATE**): both are external, unresolved business/compliance
  facts (Meta App Review completion; Meta's own confirmed OAuth scope
  names), not implementation gaps — `social_connection`'s status enum has
  no corresponding state to render differently, because the event that
  would produce one has not happened yet.

None of the five items above is a P22 code defect: each is precisely a
dependency on a not-yet-built story (`P16.03`, `P7.07`), a standing
architecture decision this pass has no authority to override (`ADR-0033`),
a different epic's generation-time data capture (`P10`), or an external,
real-world fact this team does not control (Meta). Every other AC across
`P22.01`–`P22.11` is closed in code, proven by the tests and fitness
checks this ADR and its closure passes cite.

## Consequences

`api-contracts.md` §4 gains the routes above, each attributed to this ADR.
No new table is introduced. Every closure remains reachable only under
`PROVIDER_MODE=mock` in tests/CI, and every mutation continues to write an
audit record under the real actor, never the target tenant (`ADR-0036`'s
P15.15 audit note applies unchanged).
