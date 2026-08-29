resource "aws_cloudwatch_metric_alarm" "dlq_non_empty" {
  alarm_name          = "test-dlq-non-empty"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  alarm_actions       = [var.alert_topic_arn]
  tags                = { DocRow = "DLQ non-empty", Severity = "high" }
}
