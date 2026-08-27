variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "instance_profile" {
  type = string
}

variable "instance_type" {
  description = "Lean-first baseline (aws-topology.md §8). A second instance or a larger type is gate G-A/G-B, not a default bump."
  type        = string
  default     = "t3.micro"
}

variable "ecr_repository_urls" {
  type    = map(string)
  default = {}
}

variable "tags" {
  type = map(string)
}
