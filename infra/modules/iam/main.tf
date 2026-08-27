/**
 * The least-privilege instance profile (P17.07 AC-3/AC-4).
 *
 * Every statement's `Resource` is built from this environment's own ARNs —
 * never a bare `*`, except the two AWS actions that are only ever defined at
 * account/partition scope (`ecr:GetAuthorizationToken`,
 * `logs:DescribeLogGroups` for the SSM agent's own diagnostics), each called
 * out with why. `scripts/infra/check-least-privilege.mjs` fails the plan on
 * any other wildcard Resource or Action.
 */

locals {
  prefix = "vyra-${var.environment}"
}

data "aws_iam_policy_document" "assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "instance" {
  name               = "${local.prefix}-instance"
  assume_role_policy = data.aws_iam_policy_document.assume.json
  tags               = merge(var.tags, { Name = "${local.prefix}-instance" })
}

resource "aws_iam_instance_profile" "instance" {
  name = "${local.prefix}-instance"
  role = aws_iam_role.instance.name
}

# P17.08 AC-2 — admin access is via SSM Session Manager, not an open SSH
# port. This AWS-managed policy grants no S3/SQS/Secrets/KMS access itself.
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.instance.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "scoped" {
  statement {
    sid       = "ReadOwnSecrets"
    effect    = "Allow"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [var.secrets_prefix_arn]
  }

  statement {
    sid       = "DecryptOwnKey"
    effect    = "Allow"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey*", "kms:DescribeKey"]
    resources = [var.kms_key_arn]
  }

  # P17.04 AC-4 — a process can read/write only inside its own environment's
  # key prefix, never a foreign environment's or another tenant's kind.
  statement {
    sid    = "MediaBucketOwnPrefix"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
    ]
    resources = ["${var.media_bucket_arn}/${var.environment}/*"]
  }

  statement {
    sid       = "MediaBucketList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [var.media_bucket_arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["${var.environment}/*"]
    }
  }

  statement {
    sid    = "KnowledgeBucketOwnPrefix"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
    ]
    resources = ["${var.knowledge_bucket_arn}/${var.environment}/*"]
  }

  statement {
    sid       = "KnowledgeBucketList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [var.knowledge_bucket_arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["${var.environment}/*"]
    }
  }

  statement {
    sid    = "OwnQueues"
    effect = "Allow"
    actions = [
      "sqs:SendMessage",
      "sqs:ReceiveMessage",
      "sqs:DeleteMessage",
      "sqs:GetQueueAttributes",
      "sqs:GetQueueUrl",
    ]
    resources = concat(values(var.queue_arns), values(var.dlq_arns))
  }

  statement {
    sid       = "OwnLogGroups"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [for arn in values(var.log_group_arns) : "${arn}:*"]
  }

  # ECR pull, scoped to this environment's own repositories. The pull APIs
  # (BatchGetImage/GetDownloadUrlForLayer) accept a repository ARN; only the
  # token-issuance call cannot be scoped — AWS defines
  # `ecr:GetAuthorizationToken` at the account level with no resource type,
  # so `Resource = "*"` is the only value IAM accepts for it, never a design
  # choice made here.
  statement {
    sid       = "EcrAuth"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  dynamic "statement" {
    for_each = length(var.ecr_repository_arns) > 0 ? [1] : []
    content {
      sid    = "EcrPullOwnRepositories"
      effect = "Allow"
      actions = [
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchCheckLayerAvailability",
      ]
      resources = values(var.ecr_repository_arns)
    }
  }
}

resource "aws_iam_role_policy" "scoped" {
  name   = "${local.prefix}-scoped"
  role   = aws_iam_role.instance.id
  policy = data.aws_iam_policy_document.scoped.json
}
