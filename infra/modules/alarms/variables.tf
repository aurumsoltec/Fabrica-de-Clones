variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "environment must be one of development, staging, production."
  }
}

variable "metric_namespace" {
  description = "P17.12's per-environment namespace (packages/config's METRIC_NAMESPACE) — the custom Vyra metrics every non-native alarm below reads."
  type        = string
}

variable "alert_topic_arn" {
  description = "P17.12's alarm notification target — high/medium severity alarms route here."
  type        = string
}

variable "alert_email" {
  description = "Subscriber for the critical-severity topic this module creates. Left null skips the subscription (the topic itself is still created), mirroring P17.12's own alert_email."
  type        = string
  default     = null
}

variable "kms_key_arn" {
  type = string
}

variable "ec2_instance_id" {
  type = string
}

variable "rds_identifier" {
  type = string
}

variable "tags" {
  type = map(string)
}

# observability.md §4 — every threshold and window is configuration
# (P16.02 AC-3), never a literal in the alarm resources below. Defaults are
# the sustained values the doc states; an environment may override any of
# them without touching main.tf.

variable "queue_oldest_message_age_threshold_seconds" {
  type    = number
  default = 60
}

variable "compute_cpu_threshold_percent" {
  type    = number
  default = 60
}

variable "compute_memory_threshold_percent" {
  type    = number
  default = 75
}

variable "rds_cpu_threshold_percent" {
  type    = number
  default = 60
}

variable "rds_connections_threshold_count" {
  type    = number
  default = 80
}

variable "disk_threshold_percent" {
  type    = number
  default = 70
}

variable "api_5xx_rate_threshold_percent" {
  type    = number
  default = 1
}

variable "api_read_latency_p95_threshold_ms" {
  type    = number
  default = 500
}

variable "api_write_latency_p95_threshold_ms" {
  type    = number
  default = 800
}

variable "qa_queue_oldest_age_threshold_seconds" {
  description = "RISK-18 — not fixed by observability.md itself; an explicit operational default, never invented at alarm-evaluation time."
  type        = number
  default     = 3600
}

variable "usage_commit_violation_baseline_count" {
  description = "\"above baseline\" (observability.md §4) — the baseline is 0 by default: a usage_commit_once violation is never expected at all, so the first occurrence already indicates retry pathology."
  type        = number
  default     = 0
}
