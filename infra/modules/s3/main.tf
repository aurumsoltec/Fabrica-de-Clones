/**
 * Media and knowledge buckets, private with SSE-KMS and lifecycle (P17.04).
 *
 * Every argument that names the bucket is built from `local.prefix`; this
 * module accepts no `bucket_name`-shaped input, so an unprefixed or
 * cross-environment bucket name is inexpressible through its interface
 * (P17.02 AC-2).
 *
 * The media bucket's final `aws_s3_bucket_policy` is NOT created here — it is
 * assembled by `infra/modules/cloudfront`, which merges this module's
 * baseline statements (`media_bucket_policy_baseline_json`) with the Origin
 * Access Control grant, so exactly one policy resource exists per bucket
 * (AWS permits only one). The knowledge bucket has no CloudFront origin, so
 * this module owns its policy directly.
 */

locals {
  prefix = "vyra-${var.environment}"
}

# ── Media bucket ──────────────────────────────────────────────────────────

resource "aws_s3_bucket" "media" {
  bucket = "${local.prefix}-media"
  tags   = merge(var.tags, { Name = "${local.prefix}-media" })
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket                  = aws_s3_bucket.media.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.kms_key_arn
    }
    bucket_key_enabled = true
  }
}

# aws-topology.md §5 — "Versioning enabled on media; MFA-delete not required
# at MVP." Recorded explicitly (P17.04 AC-3) rather than left implicit.
resource "aws_s3_bucket_versioning" "media" {
  bucket = aws_s3_bucket.media.id
  versioning_configuration {
    status = "Enabled"
    # MFA-delete deliberately absent at MVP — see AC-3 note above.
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  rule {
    id     = "source-intermediate-to-ia"
    status = "Enabled"
    filter {
      prefix = "${var.environment}/"
    }
    transition {
      days          = var.intermediate_artifact_ia_transition_days
      storage_class = "STANDARD_IA"
    }
    noncurrent_version_expiration {
      noncurrent_days = 365
    }
  }
}

data "aws_iam_policy_document" "media_baseline" {
  statement {
    sid    = "DenyInsecureTransport"
    effect = "Deny"
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.media.arn, "${aws_s3_bucket.media.arn}/*"]
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }

  # P17.04 AC-2 — an unencrypted PutObject is rejected, not silently
  # encrypted. The default-encryption configuration above only covers writes
  # that omit an explicit algorithm; this statement blocks anything else too.
  statement {
    sid    = "DenyNonKmsPutObject"
    effect = "Deny"
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.media.arn}/*"]
    condition {
      test     = "StringNotEquals"
      variable = "s3:x-amz-server-side-encryption"
      values   = ["aws:kms"]
    }
  }
}

# ── Knowledge bucket ──────────────────────────────────────────────────────

resource "aws_s3_bucket" "knowledge" {
  bucket = "${local.prefix}-knowledge"
  tags   = merge(var.tags, { Name = "${local.prefix}-knowledge" })
}

resource "aws_s3_bucket_public_access_block" "knowledge" {
  bucket                  = aws_s3_bucket.knowledge.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "knowledge" {
  bucket = aws_s3_bucket.knowledge.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.kms_key_arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "knowledge" {
  bucket = aws_s3_bucket.knowledge.id
  rule {
    id     = "source-intermediate-to-ia"
    status = "Enabled"
    filter {
      prefix = "${var.environment}/"
    }
    transition {
      days          = var.intermediate_artifact_ia_transition_days
      storage_class = "STANDARD_IA"
    }
  }
}

data "aws_iam_policy_document" "knowledge_baseline" {
  statement {
    sid    = "DenyInsecureTransport"
    effect = "Deny"
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.knowledge.arn, "${aws_s3_bucket.knowledge.arn}/*"]
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }

  statement {
    sid    = "DenyNonKmsPutObject"
    effect = "Deny"
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.knowledge.arn}/*"]
    condition {
      test     = "StringNotEquals"
      variable = "s3:x-amz-server-side-encryption"
      values   = ["aws:kms"]
    }
  }
}

resource "aws_s3_bucket_policy" "knowledge" {
  bucket = aws_s3_bucket.knowledge.id
  policy = data.aws_iam_policy_document.knowledge_baseline.json
}
