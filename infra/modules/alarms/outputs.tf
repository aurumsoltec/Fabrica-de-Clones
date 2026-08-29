output "critical_topic_arn" {
  value = aws_sns_topic.critical.arn
}

output "alarm_arns" {
  description = "Every alarm this module declares, by Terraform resource address — the inventory test's Terraform-side cross-check."
  value = concat(
    [for k, a in aws_cloudwatch_metric_alarm.dlq_non_empty : a.arn],
    [for k, a in aws_cloudwatch_metric_alarm.queue_oldest_message_age : a.arn],
    [aws_cloudwatch_metric_alarm.api_5xx_rate.arn],
    [aws_cloudwatch_metric_alarm.api_p95_latency_read.arn],
    [aws_cloudwatch_metric_alarm.api_p95_latency_write.arn],
    [aws_cloudwatch_metric_alarm.compute_cpu.arn],
    [aws_cloudwatch_metric_alarm.compute_memory.arn],
    [aws_cloudwatch_metric_alarm.rds_cpu.arn],
    [aws_cloudwatch_metric_alarm.rds_connections.arn],
    [aws_cloudwatch_metric_alarm.disk.arn],
    [aws_cloudwatch_metric_alarm.provider_breaker_open.arn],
    [aws_cloudwatch_metric_alarm.provider_auth_error.arn],
    [for k, a in aws_cloudwatch_metric_alarm.provider_low_balance : a.arn],
    [aws_cloudwatch_metric_alarm.consent_propagation_failed.arn],
    [aws_cloudwatch_metric_alarm.render_stuck.arn],
    [aws_cloudwatch_metric_alarm.ingestion_failed.arn],
    [aws_cloudwatch_metric_alarm.committed_without_asset.arn],
    [aws_cloudwatch_metric_alarm.qa_queue_oldest_age.arn],
    [aws_cloudwatch_metric_alarm.usage_commit_violation.arn],
    [aws_cloudwatch_metric_alarm.secret_scan_finding.arn],
  )
}
