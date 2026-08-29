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

variable "tags" {
  type = map(string)
}
