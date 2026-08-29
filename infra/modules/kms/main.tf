/**
 * One customer-managed key per environment (P17.07 AC-2), encrypting that
 * environment's Secrets Manager secrets, S3 buckets, RDS storage and SQS
 * messages. No other environment's key policy ever names this environment's
 * principals — that disjointness is what `scripts/infra/check-separation.mjs`
 * (P17.02 AC-4) asserts.
 */

locals {
  prefix = "vyra-${var.environment}"
}

data "aws_caller_identity" "current" {}

resource "aws_kms_key" "workload" {
  description             = "${local.prefix} workload key — secrets, S3, RDS, SQS (ADR-0022)"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  policy                  = data.aws_iam_policy_document.workload.json
  tags                    = merge(var.tags, { Name = "${local.prefix}-workload" })
}

resource "aws_kms_alias" "workload" {
  name          = "alias/${local.prefix}-workload"
  target_key_id = aws_kms_key.workload.key_id
}

# Root account administration + the AWS services this key encrypts for, all
# scoped to the account the key lives in. No cross-environment principal is
# ever named — when the three-account topology (ASM-P17-02) is in place, this
# is also a hard account boundary; in the single-account fallback it is the
# construction-time guarantee `check-separation.mjs` verifies.
data "aws_iam_policy_document" "workload" {
  statement {
    sid    = "AccountRootAdmin"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"]
    }
    actions   = ["kms:*"]
    resources = ["*"]
  }

  statement {
    sid    = "AllowServiceUseWithinAccount"
    effect = "Allow"
    principals {
      type        = "Service"
      identifiers = ["secretsmanager.amazonaws.com", "s3.amazonaws.com", "rds.amazonaws.com", "sqs.amazonaws.com", "logs.${data.aws_region.current.name}.amazonaws.com"]
    }
    actions = [
      "kms:Decrypt",
      "kms:GenerateDataKey*",
      "kms:DescribeKey",
    ]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:CallerAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

data "aws_region" "current" {}
