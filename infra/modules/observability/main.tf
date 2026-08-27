/**
 * Substrate only (P17.12): log groups, a metric namespace name, an alarm
 * notification target. Deliberately absent from this module, forever, per
 * NG2 / AC-5: any `aws_cloudwatch_metric_alarm`, `aws_cloudwatch_dashboard`
 * or `aws_cloudwatch_composite_alarm` resource — those are P16's. The
 * boundary is enforced by `scripts/infra/check-scalability-gate.mjs`'s
 * sibling, `scripts/infra/check-observability-boundary.mjs`, which fails the
 * plan if this module (or anything under `infra/`) contains one.
 */

locals {
  prefix = "vyra-${var.environment}"
}

resource "aws_cloudwatch_log_group" "process" {
  for_each = toset(var.processes)

  name              = "/vyra/${var.environment}/${each.key}"
  retention_in_days = var.retention_days
  kms_key_id        = var.kms_key_arn

  tags = merge(var.tags, { Name = "/vyra/${var.environment}/${each.key}" })
}

# P17.12 AC-2 — one metric namespace per environment, its name surfaced to
# `packages/config` (see METRIC_NAMESPACE in packages/config/src/schema.ts)
# so P16.01 emits into it rather than inventing one.
locals {
  metric_namespace = "Vyra/${title(var.environment)}"
}

# P17.12 AC-3 — an alarm notification target that already routes somewhere,
# so P16.02 attaches alarms to it rather than creating the target itself.
resource "aws_sns_topic" "alerts" {
  name              = "${local.prefix}-alerts"
  kms_master_key_id = var.kms_key_arn
  tags              = merge(var.tags, { Name = "${local.prefix}-alerts" })
}

resource "aws_sns_topic_subscription" "alert_email" {
  count     = var.alert_email == null ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
