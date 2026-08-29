resource "aws_cloudwatch_dashboard" "pipeline_health" {
  dashboard_name = "test"
  dashboard_body = jsonencode({
    widgets = [{
      type = "metric"
      properties = {
        metrics     = [[local.ns, "generation.attempt.started.count"]]
        annotations = { horizontal = [{ value = 100, label = "target" }] }
      }
    }]
  })
}
resource "aws_cloudwatch_dashboard" "provider_health" {
  dashboard_name = "test2"
  dashboard_body = jsonencode({ widgets = [] })
}
resource "aws_cloudwatch_dashboard" "commercial" {
  dashboard_name = "test3"
  dashboard_body = jsonencode({ widgets = [] })
}
resource "aws_cloudwatch_dashboard" "platform" {
  dashboard_name = "test4"
  dashboard_body = jsonencode({ widgets = [] })
}
resource "aws_cloudwatch_dashboard" "security" {
  dashboard_name = "test5"
  dashboard_body = jsonencode({ widgets = [] })
}
resource "aws_cloudwatch_dashboard" "governance" {
  dashboard_name = "test6"
  dashboard_body = jsonencode({ widgets = [] })
}
