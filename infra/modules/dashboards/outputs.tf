output "dashboard_names" {
  value = [
    aws_cloudwatch_dashboard.pipeline_health.dashboard_name,
    aws_cloudwatch_dashboard.provider_health.dashboard_name,
    aws_cloudwatch_dashboard.commercial.dashboard_name,
    aws_cloudwatch_dashboard.platform.dashboard_name,
    aws_cloudwatch_dashboard.security.dashboard_name,
    aws_cloudwatch_dashboard.governance.dashboard_name,
  ]
}
