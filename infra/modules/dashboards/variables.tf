variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "metric_namespace" {
  description = "P17.12's per-environment namespace — every custom Vyra metric widget below reads from it."
  type        = string
}

variable "ec2_instance_id" {
  type = string
}

variable "rds_identifier" {
  type = string
}
