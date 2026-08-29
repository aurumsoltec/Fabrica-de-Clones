# Remote-state bootstrap

Creates the S3 bucket and KMS key that `infra/environments/<environment>`
stores its Terraform state in (P17.01 AC-2). Terraform state cannot be stored
remotely before the remote store exists, so this root deliberately does **not**
use a remote backend for itself — its own state is local, per environment.

## Why local state here is not the NFR-12 violation it looks like

This root creates infrastructure once per environment and is touched only when
a new environment is onboarded or the state-backend design itself changes —
not on every `P17.0x` change. Its local state file (`terraform.tfstate` under
this directory, one per environment, never committed — see
`infra/.gitignore`) is kept by whoever runs the bootstrap, exactly the way the
very first resource in any from-scratch AWS account must be created by some
credential outside Terraform's own remote-state loop. It contains no secret
values, only the bucket/key resource metadata this README already documents.

## Procedure (reproducible, per environment)

Repeat once per environment (`development`, `staging`, `production`). When the
three environments live in separate AWS accounts (ASM-P17-02's target),
authenticate as that account before each run; `account_role_arn` lets a single
bootstrap operator assume into a target account instead.

```sh
cd infra/bootstrap
terraform init
terraform apply -var="environment=development"
# repeat for staging, production
```

Record the two outputs (`state_bucket`, `state_kms_key_arn`) into that
environment's `infra/environments/<environment>/backend.hcl` — see that
file's own header comment. Nothing produced here is a secret: a bucket name
and a KMS key ARN are identifiers, safe to commit.

## Re-running

`terraform apply` is idempotent; re-running against an environment that
already has a bucket changes nothing. Destroying this root's resources is a
step nobody should reach for casually — it holds the change history for every
other root's state — so it is deliberately not scripted here.

## Operational gap this bootstrap documents rather than papers over

Three separated AWS accounts (`vyra-development`, `vyra-staging`,
`vyra-production`) are the target topology (`aws-topology.md` §7,
ASM-P17-02) but do not exist yet in this execution — no account ID is
fabricated anywhere in this tree. Until they do, `account_role_arn` is left
`null` and all three environments' state buckets are created in one account,
under distinct names, with distinct KMS keys and no shared IAM principal —
the fallback `aws-topology.md` §7 explicitly permits ("at minimum, separated
resource sets with no shared identity"). The separation **property** this
epic asserts (`P17.02`) holds either way; only the account boundary is
pending a real operational decision outside this repository.
