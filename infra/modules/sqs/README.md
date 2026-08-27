# SQS module — `queues.json`

`queues.json` is the single canonical queue manifest for P17.06. Both this
Terraform module (`for_each = jsondecode(file("queues.json"))`) and
`scripts/infra/check-queue-reconciliation.mjs` read the same file, so the
provisioned resource set, the visibility-timeout assertion and the
three-way reconciliation (`aws-topology.md` §6 ↔ `apps/worker-*/src/manifest.ts`
↔ this file) can never see three different queue lists.

`p99HandlerSeconds` is a **documented engineering default**, not a measured
value — no canonical doc gives one yet (P16.01 will supply real telemetry).
Each value is a conservative estimate for that handler's expected workload
(rendering budgeted highest, notification/metrics lowest). Visibility timeout
is computed as `6 × p99HandlerSeconds` (P17.06 AC-3); revise the JSON, not the
`.tf`, once real p99 numbers exist.
