output "media_bucket_id" {
  value = aws_s3_bucket.media.id
}

output "media_bucket_arn" {
  value = aws_s3_bucket.media.arn
}

output "media_bucket_regional_domain_name" {
  value = aws_s3_bucket.media.bucket_regional_domain_name
}

output "media_bucket_policy_baseline_json" {
  description = "Merged into infra/modules/cloudfront's final media bucket policy."
  value       = data.aws_iam_policy_document.media_baseline.json
}

output "knowledge_bucket_id" {
  value = aws_s3_bucket.knowledge.id
}

output "knowledge_bucket_arn" {
  value = aws_s3_bucket.knowledge.arn
}
