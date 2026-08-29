/**
 * infra/bootstrap — creates the remote-state backend itself, so it cannot
 * depend on the backend it creates (ADR-0037).
 *
 * This root's own state is local (see README.md). It is applied once per AWS
 * account, before any `infra/environments/*` root is initialised against it.
 */

terraform {
  required_version = "= 1.15.8"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 5.100.0"
    }
  }
}
