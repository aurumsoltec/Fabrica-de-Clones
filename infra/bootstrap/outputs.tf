output "state_bucket" {
  description = "Pass as `bucket` in infra/environments/<environment>/backend.hcl."
  value       = aws_s3_bucket.state.bucket
}

output "state_kms_key_arn" {
  description = "Pass as `kms_key_id` in infra/environments/<environment>/backend.hcl."
  value       = aws_kms_key.state.arn
}

output "region" {
  value = var.region
}
