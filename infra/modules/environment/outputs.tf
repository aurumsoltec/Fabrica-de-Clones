output "prefix" {
  value = local.prefix
}

output "media_bucket_id" {
  value = module.s3.media_bucket_id
}

output "knowledge_bucket_id" {
  value = module.s3.knowledge_bucket_id
}

output "queue_urls" {
  value = module.sqs.queue_urls
}

output "rds_endpoint" {
  value     = module.rds.endpoint
  sensitive = true
}

output "secrets_prefix" {
  value = module.secrets.secrets_prefix
}

output "instance_profile_name" {
  value = module.iam.instance_profile_name
}

output "ecr_repository_urls" {
  value = module.ecr.repository_urls
}

output "cloudfront_domain_name" {
  value = module.cloudfront.distribution_domain_name
}

output "metric_namespace" {
  value = module.observability.metric_namespace
}
