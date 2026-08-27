output "secrets_prefix" {
  value = "/vyra/${var.environment}/"
}

output "secrets_prefix_arn" {
  description = <<-EOT
    Used as the Resource pattern in the instance-profile policy (P17.07 AC-3).
    The trailing `*` is the one wildcard this module cannot avoid: Secrets
    Manager appends a random suffix to every secret's real ARN, so an exact
    match is impossible — region and account are never wildcarded, and the
    path itself is this environment's namespace only, never a bare `*`.
  EOT
  value       = "arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:/vyra/${var.environment}/*"
}

output "secret_arns" {
  value = { for k, s in aws_secretsmanager_secret.this : k => s.arn }
}
