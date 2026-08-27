variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "domain_name" {
  description = "Left null until a real domain is delegated — Route53 records and the ACM cert are then skipped rather than built against an invented name."
  type        = string
  default     = null
}

variable "media_bucket" {
  type = string
}

variable "media_bucket_arn" {
  type = string
}

variable "media_bucket_policy_baseline_json" {
  description = "From infra/modules/s3 — merged with the OAC grant statement into the single bucket policy this module owns for the media bucket."
  type        = string
}

variable "media_bucket_domain" {
  type = string
}

variable "compute_origin_dns" {
  type = string
}

variable "compute_web_port" {
  type = number
}

variable "compute_api_port" {
  type = number
}

variable "signing_public_key_pem" {
  type    = string
  default = null
}

variable "tags" {
  type = map(string)
}
