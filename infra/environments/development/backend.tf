/**
 * Remote state (P17.01 AC-2). Bucket and KMS key come from
 * `infra/bootstrap` (see its README) — names only, never a secret, so this
 * is committed as concrete values rather than a `-backend-config` flag file.
 *
 * `use_lockfile = true` uses Terraform's native S3 state locking (available
 * since Terraform 1.10) — no separate DynamoDB lock table to provision or
 * pay for.
 */
terraform {
  backend "s3" {
    bucket       = "vyra-development-tfstate"
    key          = "environment/terraform.tfstate"
    region       = "sa-east-1"
    encrypt      = true
    kms_key_id   = "alias/vyra-development-tfstate"
    use_lockfile = true
  }
}
