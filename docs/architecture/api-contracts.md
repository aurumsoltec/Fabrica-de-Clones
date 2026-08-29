# VYRA — API Contracts

- **Authority**: brief §41, §42
- **Style**: REST, resource-oriented, OpenAPI-documented (ADR-0004)
- **IMPLEMENTATION NOT STARTED** — contracts only, no controllers.

## 1. Conventions

| Concern | Rule |
|---|---|
| Base | `/api/v1` |
| Auth | session cookie (`HttpOnly; Secure; SameSite=Lax`) + CSRF token on unsafe methods |
| Tenant | derived **server-side** from the session. Never accepted from client input. |
| Idempotency | `Idempotency-Key` header required on all POST that create billable or external effects |
| Pagination | cursor-based: `?cursor=&limit=` → `{ data, nextCursor }`. No offset pagination on large sets. |
| Filtering | explicit allowlisted query params per resource |
| Errors | RFC 9457 `application/problem+json` with a stable `code` |
| Correlation | `X-Correlation-Id` accepted and echoed; generated when absent |
| Versioning | additive changes only within `v1` |

**Tenant scoping rule**: no endpoint accepts `tenantId` in path, query or body
for client-facing routes. This structurally removes a whole IDOR class (T-04).

### 1.1 Error codes (stable)

`unauthenticated`, `forbidden`, `not_found`, `validation_failed`, `conflict`,
`idempotency_key_reuse`, `entitlement_exhausted`, `consent_revoked`,
`capability_unsupported`, `provider_unavailable`, `rate_limited`,
`connection_invalid`, `state_transition_not_allowed`, `internal_error`.

`internal_error` renders **HTTP 500** and is the only code for an internal or
otherwise unmapped exception (ACR-001). It carries **no** exception-derived
`detail`: no stack trace, exception class, internal message, SQL, or path ever
reaches the client. Only the fixed title and the correlation id are returned, so
FF-20 holds by construction. Adding it is additive and therefore compatible with
the "additive changes only within `v1`" rule above.

## 2. Authorization model

Every endpoint declares `(requiredRole | requiredCapability, objectScope)`.
Authorization is evaluated server-side in the application layer before the
handler body. UI hiding is never an authorization mechanism (brief §8, FF-17).

Object-scope check: load target → compare `tenant_id` to session context →
`404` (not `403`) when mismatched, to avoid existence disclosure.

### 2.1 Authentication (session mechanics, not a resource)

```
POST   /auth/login                  public   sets the session + CSRF cookie
POST   /auth/logout                 authenticated
GET    /auth/session                authenticated   current session info
GET    /auth/sessions               authenticated   this actor's active sessions
DELETE /auth/sessions/{id}          authenticated   revoke one of the caller's own sessions
POST   /auth/mfa/enroll             authenticated   ADMIN/SUPER_ADMIN — begins enrolment
POST   /auth/mfa/confirm            authenticated   confirms enrolment with a valid code
POST   /auth/mfa/challenge          pending-MFA session   replay-safe (P3.05, EX-P3-03a)
```
These predate this table's resource-oriented sections (P3) and were never
folded in; documented here rather than left implicit. `security-
architecture.md` §1.1 is the authoritative session/MFA behaviour spec —
this is the route surface only.

## 3. Client-facing resources (Portal)

### 3.1 Content requests
```
POST   /content-requests            create           portal user   Idempotency-Key
GET    /content-requests            list             portal user
GET    /content-requests/{id}       read             portal user
```
Body (create): `objective*`, `channel*`, `subject?`, `campaignId?`,
`references?[]`, `guidance?`, `format?`, `priority?`, `desiredDate?`.
Only `objective` and `channel` are required (brief §16, FR-CR03).

### 3.2 Content items and approvals
```
GET    /content-items                       list (filter: state, campaignId, channel)
GET    /content-items/{id}                  read
GET    /content-items/{id}/script           current script text, version, provenance, approval/revision state (ADR-0036, P15.06)
GET    /content-items/{id}/media/signed-url portal user   issues the short-lived signed URL for the item's media_asset (ADR-0037, P22.03)
POST   /content-items/{id}/script/approve   T05   portal user   Idempotency-Key
POST   /content-items/{id}/script/reject    T06   portal user   body: reason*
POST   /content-items/{id}/video/approve    T15   portal user   Idempotency-Key
POST   /content-items/{id}/video/reject     T16   portal user   body: reason*
POST   /content-items/{id}/cancel           T21   portal user
```
Approval actions are **resource sub-actions**, not a generic RPC endpoint
(brief §41). Each maps to exactly one state-machine transition.

### 3.3 Calendar
```
GET    /calendar?from=&to=                  list scheduled publications
POST   /content-items/{id}/schedule         T17   body: channelId*, scheduledFor*, mode
DELETE /scheduled-publications/{id}         cancel schedule
```

### 3.4 Library and media
```
GET    /media-assets/{id}                   metadata only
POST   /media-assets/{id}/download-url      issue short-lived signed URL
```
Media bytes are never proxied through the API and never served from a public
bucket (`aws-topology.md` §5).

### 3.5 Performance, plan, account
```
GET    /performance?contentItemId=&platform=&window=   snapshots only, no provider call
GET    /usage/current-cycle                            derived from ledger fold
GET    /subscription                                   plan, cycle, paymentStatus
GET    /digital-twin/status                            twin + voice state
```

### 3.6 Knowledge
```
POST   /knowledge-sources/upload-url        presigned upload target
POST   /knowledge-sources                   register uploaded object
GET    /knowledge-sources                   list with processing status
DELETE /knowledge-sources/{id}              real delete incl. chunks
```
Upload is direct-to-S3 via presigned URL with enforced content-length and
content-type; the API never receives large bodies.

### 3.7 Social connections
```
GET    /social-connections                  list with health
POST   /social-connections/{platform}/start OAuth start (state parameter bound to session)
GET    /social-connections/callback         OAuth callback
DELETE /social-connections/{id}             disconnect
```

### 3.8 Identity governance
```
GET    /consents/{id}                       active consent version, scope, allowed/prohibited uses, validity, revocation state (ADR-0036, P15.11)
POST   /consents/{id}/revoke                 body: reason*   identity-owner self-revoke (P5.02 AC-3, checked in-service, not by a role list)
```
Never exposes evidence or a secret beyond what the identity owner already
authorized. Revocation stays irreversible (ADR-0024) — the same
`RevocationService.revoke` `POST /control/consents/{id}/revoke` (§5) calls,
reachable here by the identity owner themself rather than only SUPER_ADMIN.

### 3.9 Notifications
```
GET    /notifications?cursor=&limit=        in-app notification list, newest first (P16.06, ADR-0027, OQ-P16-02)
```
Additive `v1` route closing OQ-P16-02: `database-schema.md` §3.7's
`notification` table and the `notification-send` queue already existed;
this is the read path. `recipientRef` is derived server-side from the
session (never accepted from the client, per §1's tenant-scoping rule) —
zero cross-tenant and cross-recipient leakage. Reports delivery `status`
(`pending`/`sent`/`failed`) only: the table has no read-tracking column, so
this route does not invent client-facing "read" state.

## 4. Internal resources (Studio) — internal roles only

```
GET    /studio/tenants                                    ADMIN, OPERATIONS_MANAGER
GET    /studio/content-items?tenantId=                    OPERATIONS_MANAGER
POST   /studio/content-items/{id}/requeue                 OPERATIONS_MANAGER
POST   /studio/content-items/{id}/qa                      QA_REVIEWER   T13/T14
       body: verdict* (pass|fail), findings?  -- human verdict, always required
POST   /studio/content-items/{id}/ingestion/retry          OPERATIONS_MANAGER  T11c
       retries asset copy only; never triggers a render (G-5)
POST   /studio/generation-attempts/{id}/reconcile         OPERATIONS_MANAGER
       polls the provider once; drives T12 on failure, reports (never fabricates) a succeeded outcome (ADR-0036)
GET    /studio/queues                                     OPERATIONS_MANAGER
       includes real SQS in-flight/DLQ depth per queue (ADR-0036, P15.13)
GET    /studio/qa-queue                                   OPERATIONS_MANAGER
       tenant/operator-scoped projection of ContentItems requiring human QA (ADR-0036, P15.14)
POST   /studio/digital-twins/{id}/provision               OPERATIONS_MANAGER
POST   /studio/voice-clones/{id}/verify-start             OPERATIONS_MANAGER
GET    /studio/knowledge-sources?tenantId=                CONTENT_STRATEGIST
GET    /studio/retrieval-traces/{id}?tenantId=            CONTENT_STRATEGIST   thin read over retrieval_trace + knowledge_chunk (ADR-0036, P15.12)
GET    /studio/calendar?tenantId=&from=&to=               OPERATIONS_MANAGER, PUBLISHER   thin read over P13 calendar (ADR-0036, P15.16)
       tenantId is optional — folds cross-tenant (one entry per tenant, each carrying its own tenantId) when
       omitted, per-tenant when given (ADR-0037, P22.07/P22.08). Doubles as the publishing board's four lanes
       (scheduled/publishing/published/failed = scheduled_publication.status); no separate /studio/publications route.
GET    /studio/performance?tenantId=&...                  OPERATIONS_MANAGER   thin read over P14 performance, snapshot-only (ADR-0036, P15.16)
       tenantId is optional — folds cross-tenant the same way (ADR-0037, P22.10)
POST   /studio/content-items/{id}/schedule                PUBLISHER, OPERATIONS_MANAGER   T17
       explicit tenantId; dispatches the same WorkflowEngine T17 trigger the Portal route uses (ADR-0037, P22.08)
DELETE /studio/scheduled-publications/{id}?tenantId=      PUBLISHER, OPERATIONS_MANAGER
       cancels the schedule row only, never the content item's state (ADR-0037, P22.07/P22.08)
GET    /studio/social-connections?tenantId=               OPERATIONS_MANAGER, PUBLISHER
       same projection as GET /social-connections; no token value (FF-10) (ADR-0037, P22.07)
PATCH  /studio/content-items/{id}/script                  OPERATIONS_MANAGER
       body: tenantId*, body*  -- edits the current script version in place while the item's state permits
       authoring; not a state transition (FF-06 unaffected); word_count/estimated_duration_seconds recomputed
       server-side (ADR-0037, P22.02)
GET    /studio/generation-jobs                            OPERATIONS_MANAGER
       cross-tenant projection over content_item's in-flight/blocked/failed state family; next-legal-action is
       server-computed from state + blocked_reason_code, never inferred client-side (ADR-0037, P22.05, FF-32)
GET    /studio/content-requests?tenantId=                 OPERATIONS_MANAGER
       thin projection over content_request (ADR-0037, P22.09)
GET    /studio/digital-twins?tenantId=                    OPERATIONS_MANAGER
       thin projection over digital_twin (ADR-0037, P22.09)
GET    /studio/voice-clones?tenantId=                     OPERATIONS_MANAGER
       thin projection over voice_clone (ADR-0037, P22.09)
GET    /studio/audit?tenantId=                            OPERATIONS_MANAGER, ADMIN, SUPER_ADMIN
       tenant audit trail read (ADR-0037, P22.09)
GET    /studio/consents?tenantId=                         OPERATIONS_MANAGER, ADMIN, SUPER_ADMIN
POST   /studio/consents                                   OPERATIONS_MANAGER, ADMIN, SUPER_ADMIN
       tenant-wide consent read/grant (ADR-0037, P22.09)
POST   /studio/identity-owners                            OPERATIONS_MANAGER, ADMIN, SUPER_ADMIN
       (ADR-0037, P22.09)
GET    /studio/identity-versions?tenantId=                OPERATIONS_MANAGER
       identity element version timeline (ADR-0037, P22.09)
GET    /studio/unscheduled-items?tenantId=                OPERATIONS_MANAGER, PUBLISHER
       READY items with no live schedule row (ADR-0037, P22.08)
POST   /studio/content-items/{id}/qa-claim                QA_REVIEWER
POST   /studio/content-items/{id}/qa-release              QA_REVIEWER
       single-reviewer claim/release over a QA-state item, distinct from the T13/T14 verdict itself (ADR-0037, P22.06)
POST   /studio/content-items/{id}/script/lock             OPERATIONS_MANAGER, CONTENT_STRATEGIST
POST   /studio/content-items/{id}/script/take-over        OPERATIONS_MANAGER
POST   /studio/content-items/{id}/script/release          OPERATIONS_MANAGER, CONTENT_STRATEGIST
       single-writer script lock: take, audited take-over, release (ADR-0037, P22.02)
PATCH  /studio/scheduled-publications/{id}?tenantId=       PUBLISHER, OPERATIONS_MANAGER
       reschedule a still-`scheduled` row (ADR-0037, P22.08)
GET    /studio/queues/{queue}/dlq                         OPERATIONS_MANAGER
       redacted per-message DLQ peek — envelope metadata + correlationId only, never the raw body (ADR-0037, P22.05)
GET    /studio/qa-checklist?tenantId=                      QA_REVIEWER
       tenant-configured QA checklist criteria, active-only (ADR-0037, P22.06)
GET    /studio/knowledge-sources/{id}/chunks               CONTENT_STRATEGIST
       chunk-level read for one knowledge source (ADR-0037)
GET    /studio/content-items/{id}/script?tenantId=          OPERATIONS_MANAGER
       Studio-side mirror of GET /content-items/{id}/script, explicit tenantId (ADR-0036, P15.15)
GET    /studio/content-items/{id}/generation-attempts?tenantId= OPERATIONS_MANAGER
       script version -> generation attempt -> media/result provenance chain (ADR-0037, P22.03)
GET    /studio/content-items/{id}/media/signed-url?tenantId= OPERATIONS_MANAGER
       Studio-side mirror of GET /content-items/{id}/media/signed-url, explicit tenantId (ADR-0037, P22.03)
POST   /studio/knowledge-sources/upload-url                CONTENT_STRATEGIST
POST   /studio/knowledge-sources                            CONTENT_STRATEGIST
       Studio-side mirror of the Portal upload/register pair, explicit tenantId (ADR-0037)
```

Internal routes accept an explicit `tenantId` **and** require an internal role
**and** write an audit record on every mutation.

## 5. Control resources — administration

```
GET    /control/tenants                       ADMIN
POST   /control/tenants                       SUPER_ADMIN
PATCH  /control/tenants/{id}/status           ADMIN            audited
GET    /control/plans                         ADMIN
POST   /control/subscriptions                 ADMIN
PATCH  /control/subscriptions/{id}/payment    ADMIN            body: paymentStatus, externalRef, note
GET    /control/usage?tenantId=&cycleId=      ADMIN
       response includes a computed `contribution` for the resolved cycle (ADR-0036, P15.17)
POST   /control/usage/adjustments             ADMIN   Idempotency-Key, reason*  audited
PATCH  /control/billing-cycles/{id}/revenue   ADMIN   body: tenantId*, amountMicros*, currency*   audited
       the only write path for contracted_revenue_* — manual, never inferred from paymentStatus (ADR-0036, P15.17)
GET    /control/provider-costs                ADMIN
GET    /control/provider-health               ADMIN
       reads provider_operational_snapshot; status derived from PROVIDER_MODE, never a fabricated 'healthy' (ADR-0036, P15.18)
GET    /control/provider-balance              ADMIN
       same projection as provider-health; balance NULL + reason when a provider exposes none (ADR-0036, P15.18)
GET    /control/integrations?tenantId=        ADMIN
       platform integrations and, when tenantId is given, that tenant's social connections — never merged (ADR-0036, P15.19)
GET    /control/audit?subjectType=&actorId=   SUPER_ADMIN
GET    /control/users?cursor=&limit=          SUPER_ADMIN
       internal staff roster the two routes below act on (ADR-0036, P15.19); never password_hash/mfa_secret_encrypted
POST   /control/users/{id}/roles              SUPER_ADMIN      audited, MFA required
POST   /control/users/{id}/sessions/revoke    ADMIN, SUPER_ADMIN   audited (RISK-11 — the same revocation `EX-P3-01`'s "rejected on the next request" proves)
POST   /control/consents/{id}/revoke          SUPER_ADMIN      audited, MFA required
```

`POST /control/usage/adjustments` is the **only** write path into the usage
ledger outside the workflow engine, and it is audited and idempotent.

## 6. Webhook endpoints

```
POST /webhooks/{provider}      no session; signature-verified; returns 2xx immediately
```
Behaviour is specified in `provider-architecture.md` §8. These endpoints perform
no business logic inline and never mutate content state directly.

`GET /health` (P1.08) is deliberately excluded from every section above: an
unauthenticated liveness probe, not a domain resource — the same reasoning
that excludes `/webhooks/{provider}` from the resource-oriented sections.

## 7. OpenAPI

`docs/api/openapi.yaml` is the machine-readable contract, generated from the
`packages/contracts` Zod schemas so that the spec and validation cannot drift
(FF-18). It is a build output, not a hand-maintained file.

## 8. Rate limiting

| Scope | Limit basis |
|---|---|
| authentication endpoints | per IP + per account, with lockout |
| mutation endpoints | per session |
| upload URL issuance | per tenant |
| internal/control routes | per user |

Values are configuration per environment.
