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

variable "app_security_group_id" {
  description = "The compute host's security group (P17.08's EC2 module). RDS is reachable only from here — never from the internet (aws-topology.md §4)."
  type        = string
}

variable "backup_retention_days" {
  type = number
}

variable "instance_class" {
  description = "Lean-first baseline (aws-topology.md §8). Promotion is gate G-C, not a default bump."
  type        = string
  default     = "db.t4g.micro"
}

variable "allocated_storage_gb" {
  type    = number
  default = 20
}

variable "tags" {
  type = map(string)
}
