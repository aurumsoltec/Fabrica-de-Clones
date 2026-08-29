/**
 * Every alarm in observability.md §4 (P16.02) — the substrate (log groups,
 * metric namespace, the default alert topic) is P17.12's
 * (`infra/modules/observability`), which `check-observability-boundary.mjs`
 * forbids from containing a single alarm/dashboard resource itself; this is
 * where every one of them actually lives.
 *
 * AC-4 — critical severity is distinguishable from high/medium in routing,
 * not only a tag: critical alarms notify `aws_sns_topic.critical`, every
 * other severity notifies the substrate's own `var.alert_topic_arn`.
 *
 * Each resource carries `DocRow`/`Severity` tags naming the exact
 * observability.md §4 row it implements — `scripts/infra/check-scalability-
 * gate.mjs`'s sibling for this module, the P16.02 alarm-inventory check,
 * reads them back rather than re-deriving the table a second time.
 */

locals {
  prefix = "vyra-${var.environment}"
  queues = jsondecode(file("${path.module}/../sqs/queues.json"))

  severity_topic = {
    critical = aws_sns_topic.critical.arn
    high     = var.alert_topic_arn
    medium   = var.alert_topic_arn
  }
}

resource "aws_sns_topic" "critical" {
  name              = "${local.prefix}-alerts-critical"
  kms_master_key_id = var.kms_key_arn
  tags              = merge(var.tags, { Name = "${local.prefix}-alerts-critical" })
}

resource "aws_sns_topic_subscription" "critical_email" {
  count     = var.alert_email == null ? 0 : 1
  topic_arn = aws_sns_topic.critical.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# ── 1. DLQ non-empty (any message, high) — one per queue's DLQ ────────────
resource "aws_cloudwatch_metric_alarm" "dlq_non_empty" {
  for_each = local.queues

  alarm_name          = "${local.prefix}-${each.key}-dlq-non-empty"
  alarm_description   = "DLQ non-empty (observability.md §4) — ${each.key}-dlq"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = "${local.prefix}-${each.key}-dlq" }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "DLQ non-empty", Severity = "high" })
}

# ── 2. Queue oldest-message age (> 60s for 10min, high) — one per queue ───
resource "aws_cloudwatch_metric_alarm" "queue_oldest_message_age" {
  for_each = local.queues

  alarm_name          = "${local.prefix}-${each.key}-oldest-message-age"
  alarm_description   = "Queue oldest-message age (observability.md §4) — ${each.key}"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateAgeOfOldestMessage"
  dimensions          = { QueueName = "${local.prefix}-${each.key}" }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 10
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.queue_oldest_message_age_threshold_seconds
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Queue oldest-message age", Severity = "high" })
}

# ── 3. API 5xx rate (> 1% for 5min, high) ──────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "api_5xx_rate" {
  alarm_name          = "${local.prefix}-api-5xx-rate"
  alarm_description   = "API 5xx rate (observability.md §4)"
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.api_5xx_rate_threshold_percent
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "API 5xx rate", Severity = "high" })

  metric_query {
    id = "errors"
    metric {
      namespace   = var.metric_namespace
      metric_name = "api.request.error.count"
      period      = 300
      stat        = "Sum"
    }
  }

  metric_query {
    id = "total"
    metric {
      namespace   = var.metric_namespace
      metric_name = "api.request.count"
      period      = 300
      stat        = "Sum"
    }
  }

  metric_query {
    id          = "rate"
    expression  = "(errors / total) * 100"
    label       = "API 5xx rate (%)"
    return_data = true
  }
}

# ── 4. API P95 latency (read > 500ms / write > 800ms for 15min, medium) ───
resource "aws_cloudwatch_metric_alarm" "api_p95_latency_read" {
  alarm_name          = "${local.prefix}-api-p95-latency-read"
  alarm_description   = "API P95 latency, read (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "api.request.duration_ms"
  dimensions          = { routeClass = "read" }
  extended_statistic  = "p95"
  period              = 900
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.api_read_latency_p95_threshold_ms
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "API P95 latency", Severity = "medium" })
}

resource "aws_cloudwatch_metric_alarm" "api_p95_latency_write" {
  alarm_name          = "${local.prefix}-api-p95-latency-write"
  alarm_description   = "API P95 latency, write (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "api.request.duration_ms"
  dimensions          = { routeClass = "write" }
  extended_statistic  = "p95"
  period              = 900
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.api_write_latency_p95_threshold_ms
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "API P95 latency", Severity = "medium" })
}

# ── 5. Compute CPU/memory (medium) ─────────────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "compute_cpu" {
  alarm_name          = "${local.prefix}-compute-cpu"
  alarm_description   = "Compute CPU (observability.md §4)"
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  dimensions          = { InstanceId = var.ec2_instance_id }
  statistic           = "Average"
  period              = 900
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.compute_cpu_threshold_percent
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "Compute CPU/memory", Severity = "medium" })
}

resource "aws_cloudwatch_metric_alarm" "compute_memory" {
  alarm_name          = "${local.prefix}-compute-memory"
  alarm_description   = "Compute memory (observability.md §4) — requires the CloudWatch agent's mem_used_percent metric on the instance."
  namespace           = "CWAgent"
  metric_name         = "mem_used_percent"
  dimensions          = { InstanceId = var.ec2_instance_id }
  statistic           = "Average"
  period              = 900
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.compute_memory_threshold_percent
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "Compute CPU/memory", Severity = "medium" })
}

# ── 6. RDS CPU / connections (medium) ──────────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "rds_cpu" {
  alarm_name          = "${local.prefix}-rds-cpu"
  alarm_description   = "RDS CPU (observability.md §4)"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = var.rds_identifier }
  statistic           = "Average"
  period              = 900
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.rds_cpu_threshold_percent
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "RDS CPU / connections", Severity = "medium" })
}

resource "aws_cloudwatch_metric_alarm" "rds_connections" {
  alarm_name          = "${local.prefix}-rds-connections"
  alarm_description   = "RDS connections (observability.md §4)"
  namespace           = "AWS/RDS"
  metric_name         = "DatabaseConnections"
  dimensions          = { DBInstanceIdentifier = var.rds_identifier }
  statistic           = "Average"
  period              = 900
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.rds_connections_threshold_count
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "RDS CPU / connections", Severity = "medium" })
}

# ── 7. Disk (> 70%, medium) ─────────────────────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "disk" {
  alarm_name          = "${local.prefix}-disk"
  alarm_description   = "Disk usage (observability.md §4) — requires the CloudWatch agent's disk_used_percent metric on the instance."
  namespace           = "CWAgent"
  metric_name         = "disk_used_percent"
  dimensions          = { InstanceId = var.ec2_instance_id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.disk_threshold_percent
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "Disk", Severity = "medium" })
}

# ── 8. Provider breaker open (any, high) ────────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "provider_breaker_open" {
  alarm_name          = "${local.prefix}-provider-breaker-open"
  alarm_description   = "Provider breaker open (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "provider.breaker.state"
  dimensions          = { state = "open" }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Provider breaker open", Severity = "high" })
}

# ── 9. Provider auth error (any, critical) ──────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "provider_auth_error" {
  alarm_name          = "${local.prefix}-provider-auth-error"
  alarm_description   = "Provider auth error (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "provider.call.error.count"
  dimensions          = { errorClass = "authentication" }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["critical"]]
  ok_actions          = [local.severity_topic["critical"]]
  tags                = merge(var.tags, { DocRow = "Provider auth error", Severity = "critical" })
}

# ── 10. Provider low balance (below threshold, high) ────────────────────────
resource "aws_cloudwatch_metric_alarm" "provider_low_balance" {
  for_each = toset(["web_studio", "api"])

  alarm_name          = "${local.prefix}-provider-low-balance-${each.key}"
  alarm_description   = "Provider low balance (observability.md §4) — ${each.key}"
  namespace           = var.metric_namespace
  metric_name         = "provider.balance.depleted"
  dimensions          = { vendor = "heygen", kind = each.key }
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Provider low balance", Severity = "high" })
}

# ── 11. Consent revocation propagation failed (any, critical) ──────────────
resource "aws_cloudwatch_metric_alarm" "consent_propagation_failed" {
  alarm_name          = "${local.prefix}-consent-propagation-failed"
  alarm_description   = "Consent revocation propagation failed (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "identity.propagation_failure.count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["critical"]]
  ok_actions          = [local.severity_topic["critical"]]
  tags                = merge(var.tags, { DocRow = "Consent revocation propagation failed", Severity = "critical" })
}

# ── 12. Render stuck in RENDERING (beyond timeout, high) ───────────────────
resource "aws_cloudwatch_metric_alarm" "render_stuck" {
  alarm_name          = "${local.prefix}-render-stuck"
  alarm_description   = "Render stuck in RENDERING (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "reconciliation.stuck_items.count"
  dimensions          = { loop = "render" }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Render stuck in RENDERING", Severity = "high" })
}

# ── 13. Ingestion failed after retry budget (any BLOCKED(ingestion_failed), high) ──
resource "aws_cloudwatch_metric_alarm" "ingestion_failed" {
  alarm_name          = "${local.prefix}-ingestion-failed"
  alarm_description   = "Ingestion failed after retry budget (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "ingestion.failed.count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Ingestion failed after retry budget", Severity = "high" })
}

# ── 14. Committed generation without ingested asset (age > threshold, high) ─
resource "aws_cloudwatch_metric_alarm" "committed_without_asset" {
  alarm_name          = "${local.prefix}-committed-without-asset"
  alarm_description   = "Committed generation without ingested asset, RISK-19 (observability.md §4) — the metric itself is pre-filtered to items already past the age threshold."
  namespace           = var.metric_namespace
  metric_name         = "ingestion.committed_without_asset.count"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Committed generation without ingested asset", Severity = "high" })
}

# ── 15. QA queue oldest item age (above configured threshold, medium) ──────
resource "aws_cloudwatch_metric_alarm" "qa_queue_oldest_age" {
  alarm_name          = "${local.prefix}-qa-queue-oldest-age"
  alarm_description   = "QA queue oldest item age, RISK-18 (observability.md §4)"
  namespace           = var.metric_namespace
  metric_name         = "qa.queue_oldest_age_seconds"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.qa_queue_oldest_age_threshold_seconds
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["medium"]]
  ok_actions          = [local.severity_topic["medium"]]
  tags                = merge(var.tags, { DocRow = "QA queue oldest item age", Severity = "medium" })
}

# ── 16. Usage commit constraint violation rate (above baseline, high) ──────
resource "aws_cloudwatch_metric_alarm" "usage_commit_violation" {
  alarm_name          = "${local.prefix}-usage-commit-violation"
  alarm_description   = "Usage commit constraint violation rate (observability.md §4) — indicates retry pathology"
  namespace           = var.metric_namespace
  metric_name         = "usage.commit_violation.count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.usage_commit_violation_baseline_count
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["high"]]
  ok_actions          = [local.severity_topic["high"]]
  tags                = merge(var.tags, { DocRow = "Usage commit constraint violation rate", Severity = "high" })
}

# ── 17. Secret scan finding (any, critical) ─────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "secret_scan_finding" {
  alarm_name          = "${local.prefix}-secret-scan-finding"
  alarm_description   = "Secret scan finding, FF-19 (observability.md §4) — published by the CI security/static stage, not a running process."
  namespace           = var.metric_namespace
  metric_name         = "security.secret_scan_finding.count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.severity_topic["critical"]]
  ok_actions          = [local.severity_topic["critical"]]
  tags                = merge(var.tags, { DocRow = "Secret scan finding", Severity = "critical" })
}
