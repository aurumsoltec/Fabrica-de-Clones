variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "processes" {
  description = "architecture.md §2.1 — one log group per process per environment (P17.12 AC-1)."
  type        = list(string)
}

variable "retention_days" {
  type = number
  validation {
    condition     = var.retention_days > 0
    error_message = "Explicit retention is required — 0 (never expire) is not permitted (P17.12 AC-1)."
  }
}

variable "alert_email" {
  type    = string
  default = null
}

variable "kms_key_arn" {
  type = string
}

variable "tags" {
  type = map(string)
}
