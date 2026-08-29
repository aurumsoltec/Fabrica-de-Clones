resource "aws_cloudwatch_metric_alarm" "invented" {
  alarm_name          = "test-invented"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  alarm_actions       = [local.severity_topic["high"]]
  tags                = { DocRow = "An alarm nobody documented", Severity = "high" }
}
