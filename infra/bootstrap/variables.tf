variable "environment" {
  description = "The single environment this bootstrap run provisions a state backend for."
  type        = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production (aws-topology.md §7)."
  }
}

variable "region" {
  description = "ADR-0019 — sa-east-1 is the only sanctioned region."
  type        = string
  default     = "sa-east-1"
  validation {
    condition     = var.region == "sa-east-1"
    error_message = "ADR-0019 fixes the region to sa-east-1. No other region is sanctioned."
  }
}

variable "account_role_arn" {
  description = <<-EOT
    Optional role to assume before provisioning this environment's state
    backend. Set this once the environment has its own AWS account
    (ASM-P17-02 / OQ-P17-01: three separated accounts is the target). Left
    null, bootstrap runs against the caller's default credentials, i.e. the
    single-account fallback aws-topology.md §7 permits when separate accounts
    do not yet exist. No account id or ARN is fabricated here.
  EOT
  type        = string
  default     = null
}
