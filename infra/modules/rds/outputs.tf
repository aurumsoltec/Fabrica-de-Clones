output "endpoint" {
  value     = aws_db_instance.this.endpoint
  sensitive = true
}

output "master_user_secret_arn" {
  description = "The RDS-managed master credential secret (AWS creates and rotates this automatically — no value ever passes through Terraform state as plaintext)."
  value       = aws_db_instance.this.master_user_secret[0].secret_arn
}

output "db_security_group_id" {
  value = aws_security_group.db.id
}

output "identifier" {
  description = "P16.02 — the AWS/RDS CloudWatch dimension (DBInstanceIdentifier) the CPU/connections alarms key off."
  value       = aws_db_instance.this.identifier
}
