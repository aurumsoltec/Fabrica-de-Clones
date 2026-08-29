output "workload_key_arn" {
  value = aws_kms_key.workload.arn
}

output "workload_key_id" {
  value = aws_kms_key.workload.key_id
}
