variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "processes" {
  type = list(string)
}

variable "retained_image_count" {
  description = "P17.09 AC-6 — enough history that P17.08's rollback target always exists."
  type        = number
  default     = 20
}

variable "tags" {
  type = map(string)
}
