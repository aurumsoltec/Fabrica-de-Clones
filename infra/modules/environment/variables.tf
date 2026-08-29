variable "environment" {
  description = "One of development, staging, production (aws-topology.md §7). Every resource name in this module set is derived from this value; no submodule accepts a free-form name (P17.02 AC-2)."
  type        = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "region" {
  description = "ADR-0019 — sa-east-1 is the only sanctioned region. Passed through from the environment root; never redeclared with a different default."
  type        = string
  validation {
    condition     = var.region == "sa-east-1"
    error_message = "ADR-0019 fixes the region to sa-east-1. No other region is sanctioned."
  }
}

variable "provider_mode" {
  description = <<-EOT
    NFR-13 / aws-topology.md §7: PROVIDER_MODE is `mock` everywhere except
    production. A `live` value outside production must be an explicit,
    time-boxed override, never the silent default.
  EOT
  type        = string
  default     = "mock"
  validation {
    condition     = contains(["mock", "live"], var.provider_mode)
    error_message = "provider_mode must be mock or live."
  }
  validation {
    condition     = var.environment == "production" || var.provider_mode == "mock"
    error_message = "PROVIDER_MODE=live outside production requires an explicit, time-boxed override — do not flip this default without recording why (aws-topology.md §7, NFR-13)."
  }
}

variable "log_retention_days" {
  description = "P17.12 AC-1 — explicit per-environment CloudWatch log retention. No default of 'never expire'."
  type        = number
  default     = 30
  validation {
    condition     = var.log_retention_days > 0
    error_message = "log_retention_days must be a positive, explicit value — 0 (never expire) is not permitted (P17.12 AC-1)."
  }
}

variable "rds_backup_retention_days" {
  description = "OQ-P17-02 — backup/PITR retention is per-environment configuration with a documented default (7 days), not an architectural invention."
  type        = number
  default     = 7
  validation {
    condition     = var.rds_backup_retention_days >= 1 && var.rds_backup_retention_days <= 35
    error_message = "RDS automated backup retention must be between 1 and 35 days (AWS limit)."
  }
}

variable "domain_name" {
  description = <<-EOT
    The environment's public hostname (P17.03 AC-3). Left null until a real
    domain is registered/delegated — Route53/CloudFront resources are then
    skipped rather than built against an invented name (§10/§31 of the
    fast-track instructions: an unset domain is an operational gate, not an
    architecture defect).
  EOT
  type        = string
  default     = null
}

variable "alert_email" {
  description = "P17.12 AC-3 — subscriber for this environment's alarm notification target. Left null skips the subscription (the topic itself is still created)."
  type        = string
  default     = null
}

variable "cloudfront_signing_public_key_pem" {
  description = <<-EOT
    RSA public key (PEM) CloudFront trusts to validate signed media URLs
    (P17.03 AC-4). Left null until the application-side signing keypair
    (owned by P11.07 — VYRA does not fabricate a signing keypair inside
    infrastructure code) exists; the media behavior then falls back to
    OAC-only protection with no signed-URL enforcement at the edge. This is
    an explicit, recorded operational gap, not a silent downgrade.
  EOT
  type        = string
  default     = null
}

variable "account_role_arn" {
  description = "Documentation passthrough only — the provider block lives in the environment root, not here. Recorded so `terraform plan` output shows which role a given apply targets."
  type        = string
  default     = null
}
