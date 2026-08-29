output "media_bucket_id" {
  value = module.environment.media_bucket_id
}

output "knowledge_bucket_id" {
  value = module.environment.knowledge_bucket_id
}

output "cloudfront_domain_name" {
  value = module.environment.cloudfront_domain_name
}

output "ecr_repository_urls" {
  value = module.environment.ecr_repository_urls
}

output "instance_profile_name" {
  value = module.environment.instance_profile_name
}

output "metric_namespace" {
  value = module.environment.metric_namespace
}
