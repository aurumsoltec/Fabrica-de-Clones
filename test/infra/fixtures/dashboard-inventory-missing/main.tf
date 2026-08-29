resource "aws_cloudwatch_dashboard" "pipeline_health" {
  dashboard_name = "test-pipeline-health"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric"
        properties = {
          metrics = [[local.ns, "generation.attempt.started.count"]]
        }
      }
    ]
  })
}
