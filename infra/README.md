# infra/ — Terraform (ADR-0037)

Implements `docs/architecture/aws-topology.md` for three environments
(`development`, `staging`, `production` — `aws-topology.md` §7). See
`docs/epics/epic-P17.md` for the full story set this tree closes.

## Layout

```
infra/
  bootstrap/            # one-time, per-environment remote-state backend (see its README)
  modules/
    kms/                 # P17.07 — one CMK per environment
    secrets/             # P17.07 — Secrets Manager containers (no values)
    iam/                 # P17.07 — least-privilege instance profile
    s3/                  # P17.04 — media + knowledge buckets
    sqs/                 # P17.06 — the nine queues + DLQs
    rds/                 # P17.05 — PostgreSQL + pgvector, Single-AZ
    ecr/                 # P17.09 — one repository per process
    ec2/                 # P17.08 — the compute host
    cloudfront/          # P17.03 — Route53 + CloudFront + OAC
    observability/       # P17.12 — log groups, metric namespace, alarm target
    environment/          # P17.02 — the one composition every environment instantiates
  environments/
    development/          # calls modules/environment with environment = "development"
    staging/
    production/
```

Every module accepts `environment` and derives its own resource names from
it (`local.prefix = "vyra-${environment}"`) — no module accepts a free-form
name (P17.02 AC-2), which is what makes an unprefixed or cross-environment
resource inexpressible rather than merely discouraged. `scripts/infra/*.mjs`
statically enforces this and the rest of the machine-checkable properties
this epic requires; see that directory's own comments and `test/infra/`.

## Applying a change

```sh
cd infra/environments/<environment>
terraform init
terraform plan
terraform apply
```

`infra/bootstrap/README.md` covers the one-time step before the first
`terraform init` succeeds (the remote-state bucket does not exist yet).

## What is NOT here

- Secret **values** — `infra/modules/secrets` creates containers only; a
  value is set outside Terraform (NG5, P4.11 owns the runtime resolver).
- Alarms, dashboards and runbooks — `infra/modules/observability` creates
  only the substrate; `P16` owns their content (NG2).
- Application deployment — `infra/modules/ec2` provisions the host and its
  container runtime; deploying an image is `scripts/deploy/*` and the CI
  `deploy`/`smoke` stages (P17.11), not a Terraform apply.
- A fourth AWS account structure invention — `ASM-P17-02`'s three-account
  target is modelled via `account_role_arn` (nullable) on every environment
  root; see `infra/bootstrap/README.md`'s "operational gap" section for what
  is pending outside this repository.
