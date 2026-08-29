provider "aws" {
  region = var.region

  dynamic "assume_role" {
    for_each = var.account_role_arn == null ? [] : [var.account_role_arn]
    content {
      role_arn = assume_role.value
    }
  }

  default_tags {
    tags = { Project = "vyra", Environment = "development", ManagedBy = "terraform" }
  }
}

# CloudFront/ACM certificates must be requested in us-east-1 regardless of
# the stack's region (AWS product constraint — see infra/modules/cloudfront).
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  dynamic "assume_role" {
    for_each = var.account_role_arn == null ? [] : [var.account_role_arn]
    content {
      role_arn = assume_role.value
    }
  }

  default_tags {
    tags = { Project = "vyra", Environment = "development", ManagedBy = "terraform" }
  }
}

module "environment" {
  source = "../../modules/environment"
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  environment                       = "development"
  region                            = var.region
  account_role_arn                  = var.account_role_arn
  domain_name                       = var.domain_name
  alert_email                       = var.alert_email
  cloudfront_signing_public_key_pem = var.cloudfront_signing_public_key_pem
  log_retention_days                = var.log_retention_days
  rds_backup_retention_days         = var.rds_backup_retention_days
  provider_mode                     = var.provider_mode
}
