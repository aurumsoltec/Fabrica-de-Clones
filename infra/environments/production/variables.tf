variable "region" {
  type    = string
  default = "sa-east-1"
  validation {
    condition     = var.region == "sa-east-1"
    error_message = "ADR-0019 fixes the region to sa-east-1."
  }
}

variable "account_role_arn" {
  description = "Null in the single-account fallback (ASM-P17-02). Set once this environment has its own AWS account."
  type        = string
  default     = null
}

variable "domain_name" {
  type    = string
  default = null
}

variable "alert_email" {
  type    = string
  default = null
}

variable "cloudfront_signing_public_key_pem" {
  type    = string
  default = null
}

variable "log_retention_days" {
  type    = number
  default = 90
}

variable "rds_backup_retention_days" {
  type    = number
  default = 30
}

variable "provider_mode" {
  type    = string
  default = "live"
}
