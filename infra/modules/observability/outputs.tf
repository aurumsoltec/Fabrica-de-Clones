output "log_group_arns" {
  value = { for k, g in aws_cloudwatch_log_group.process : k => g.arn }
}

output "metric_namespace" {
  value = local.metric_namespace
}

output "alert_topic_arn" {
  value = aws_sns_topic.alerts.arn
}
