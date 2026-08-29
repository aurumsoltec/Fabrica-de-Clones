variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "kms_key_arn" {
  description = "The environment's workload KMS key (P17.07). Every object write is SSE-KMS with this key — never SSE-S3, never a foreign environment's key."
  type        = string
}

variable "tags" {
  type = map(string)
}

variable "intermediate_artifact_ia_transition_days" {
  description = "aws-topology.md §5 — source/intermediate artifacts transition to Infrequent Access after 90 days."
  type        = number
  default     = 90
}
