/**
 * The one composition every environment instantiates (P17.02 AC-1).
 *
 * `infra/environments/{development,staging,production}` each call this
 * module once with their own `environment` value and nothing else
 * structural — a resource exists in all three environments or in none,
 * because there is exactly one place a resource is added: here.
 *
 * Submodules are wired in the dependency order `docs/epics/epic-P17.md`
 * gives the stories that own them: kms → secrets/iam → s3 → sqs → rds →
 * cloudfront → ecr → ec2 → observability.
 */

terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.us_east_1]
    }
  }
}

locals {
  # The one place the naming prefix is computed. Every submodule receives
  # `environment` and derives `local.prefix = "vyra-${environment}"` itself
  # (P17.02 AC-2) rather than accepting a name built here, but this local
  # documents the convention for readers of this composition.
  prefix = "vyra-${var.environment}"

  tags = {
    Project     = "vyra"
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

module "kms" {
  source      = "../kms"
  environment = var.environment
  tags        = local.tags
}

module "secrets" {
  source      = "../secrets"
  environment = var.environment
  kms_key_arn = module.kms.workload_key_arn
  tags        = local.tags
}

module "s3" {
  source      = "../s3"
  environment = var.environment
  kms_key_arn = module.kms.workload_key_arn
  tags        = local.tags
}

module "sqs" {
  source      = "../sqs"
  environment = var.environment
  kms_key_arn = module.kms.workload_key_arn
  tags        = local.tags
}

module "rds" {
  source                = "../rds"
  environment           = var.environment
  kms_key_arn           = module.kms.workload_key_arn
  backup_retention_days = var.rds_backup_retention_days
  app_security_group_id = module.ec2.app_security_group_id
  tags                  = local.tags
}

module "observability" {
  source         = "../observability"
  environment    = var.environment
  processes      = local.processes
  retention_days = var.log_retention_days
  alert_email    = var.alert_email
  kms_key_arn    = module.kms.workload_key_arn
  tags           = local.tags
}

module "alarms" {
  source           = "../alarms"
  environment      = var.environment
  metric_namespace = module.observability.metric_namespace
  alert_topic_arn  = module.observability.alert_topic_arn
  alert_email      = var.alert_email
  kms_key_arn      = module.kms.workload_key_arn
  ec2_instance_id  = module.ec2.instance_id
  rds_identifier   = module.rds.identifier
  tags             = local.tags
}

module "dashboards" {
  source           = "../dashboards"
  environment      = var.environment
  metric_namespace = module.observability.metric_namespace
  ec2_instance_id  = module.ec2.instance_id
  rds_identifier   = module.rds.identifier
}

module "ecr" {
  source      = "../ecr"
  environment = var.environment
  processes   = local.processes
  tags        = local.tags
}

module "iam" {
  source               = "../iam"
  environment          = var.environment
  kms_key_arn          = module.kms.workload_key_arn
  secrets_prefix_arn   = module.secrets.secrets_prefix_arn
  media_bucket_arn     = module.s3.media_bucket_arn
  knowledge_bucket_arn = module.s3.knowledge_bucket_arn
  queue_arns           = module.sqs.queue_arns
  dlq_arns             = module.sqs.dlq_arns
  log_group_arns       = module.observability.log_group_arns
  ecr_repository_arns  = module.ecr.repository_arns
  tags                 = local.tags
}

module "ec2" {
  source              = "../ec2"
  environment         = var.environment
  instance_profile    = module.iam.instance_profile_name
  ecr_repository_urls = module.ecr.repository_urls
  tags                = local.tags
}

module "cloudfront" {
  source = "../cloudfront"
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }
  environment                       = var.environment
  domain_name                       = var.domain_name
  media_bucket                      = module.s3.media_bucket_id
  media_bucket_arn                  = module.s3.media_bucket_arn
  media_bucket_policy_baseline_json = module.s3.media_bucket_policy_baseline_json
  media_bucket_domain               = module.s3.media_bucket_regional_domain_name
  compute_origin_dns                = module.ec2.public_dns
  compute_web_port                  = module.ec2.web_port
  compute_api_port                  = module.ec2.api_port
  signing_public_key_pem            = var.cloudfront_signing_public_key_pem
  tags                              = local.tags
}

locals {
  # architecture.md §2.1 — the five processes every environment runs and
  # every process-shaped module (ECR, observability log groups, EC2 compose)
  # must agree on identically.
  processes = ["web", "api", "worker-ai", "worker-media", "worker-social"]
}
