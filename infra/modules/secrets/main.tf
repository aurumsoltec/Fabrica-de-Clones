/**
 * Secret containers only (P17.07 AC-1 / NG5). No `aws_secretsmanager_secret_version`
 * resource exists anywhere in this module — a value is never set by Terraform,
 * never appears in a plan, and never enters state. Populating a container is
 * an operational action outside this repository (console, CLI, or the
 * rotation Lambda a future story may add), by a principal with narrower
 * access than whoever can run `terraform apply` here.
 *
 * Path: `/vyra/<environment>/<name>` — this exact string (leading slash) is
 * what `packages/config/src/secrets.ts`'s `SecretResolver.pathFor()` already
 * computes at runtime; the two must never diverge.
 */

locals {
  secret_names = jsondecode(file("${path.module}/secrets.json"))
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

resource "aws_secretsmanager_secret" "this" {
  for_each = local.secret_names

  name        = "/vyra/${var.environment}/${each.key}"
  description = each.value
  kms_key_id  = var.kms_key_arn

  tags = merge(var.tags, { Name = "/vyra/${var.environment}/${each.key}" })
}
