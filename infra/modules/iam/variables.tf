variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "kms_key_arn" {
  type = string
}

variable "secrets_prefix_arn" {
  type = string
}

variable "media_bucket_arn" {
  type = string
}

variable "knowledge_bucket_arn" {
  type = string
}

variable "queue_arns" {
  type = map(string)
}

variable "dlq_arns" {
  type = map(string)
}

variable "log_group_arns" {
  type = map(string)
}

variable "ecr_repository_arns" {
  description = "Passed in P17.08's environment wiring once EC2/ECR are both composed; defaults to empty so this module is independently testable."
  type        = map(string)
  default     = {}
}

variable "tags" {
  type = map(string)
}
