# ADR-0036 — Terraform as the Infrastructure-as-Code tool

**Status**: Accepted · **Authority**: `docs/epics/epic-P17.md` ASM-P17-01, story `P17.01`

## Context
`aws-topology.md` describes the target AWS resources but names no IaC tool —
the same gap `P1.01` closed for the package manager. Epic P17 turns the
topology into provisioned, reproducible infrastructure and must pick one tool,
once, on the same basis `P1.01` picked pnpm: recorded here and in the epic
assumption, not re-litigated per story.

## Decision
**Terraform** (HashiCorp, MPL-2.0 core) is the IaC tool for all of `infra/`.

- Terraform core and the `hashicorp/aws` provider version are pinned in each
  environment root (`infra/environments/*/versions.tf`), not left to whatever
  the operator's machine happens to have installed.
- State is remote, per environment, versioned and KMS-encrypted (`P17.01`
  AC-2), bootstrapped by `infra/bootstrap/` (documented, reproducible,
  `infra/bootstrap/README.md`).
- Composition is by module: `infra/modules/*` holds one reusable module per
  resource family (S3, RDS, SQS, IAM/KMS/Secrets, CloudFront, EC2, ECR,
  observability substrate); `infra/modules/environment` composes them once;
  `infra/environments/{development,staging,production}` each instantiate that
  one composition with environment-scoped variables (`P17.02` AC-1). No
  resource is hand-duplicated per environment.
- CI authenticates to AWS via GitHub Actions OIDC federation to a
  least-privilege, per-environment role — never a long-lived access key
  (`cicd.md` §6, `P17.01` AC-3).

## Alternatives rejected
- **Pulumi** — rejected: introduces a second language runtime (TypeScript/Go/
  Python) as a dependency of the infrastructure layer itself, for no
  capability this epic needs; the HCL plan/apply/state model is sufficient.
- **AWS CDK** — rejected: couples IaC authoring to the AWS SDK's abstraction
  layer and to `cdk synth`'s CloudFormation output, which is harder to
  `plan`/diff deterministically in CI than Terraform's native plan.
- **Raw CloudFormation** — rejected: no first-class remote-state locking
  primitive equivalent to Terraform's, weaker cross-stack composition for the
  module reuse `P17.02` AC-1 requires.
- **Running more than one of the above in parallel** — rejected outright:
  two IaC tools describing overlapping AWS resources is drift waiting to
  happen; `P17` instructions require exactly one.

## Consequences
- Every `P17.0x` story after this one authors Terraform under `infra/`,
  reusing the module/version/state conventions fixed here.
- A different tool may be substituted only by amending this ADR and
  `P17.01`, per `ASM-P17-01`.
- Terraform's own state file becomes a resource that itself needs least-
  privilege access control and encryption — addressed directly in
  `infra/bootstrap/` and in the per-environment backend configuration.
