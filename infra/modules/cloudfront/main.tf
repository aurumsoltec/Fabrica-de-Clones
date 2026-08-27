/**
 * Route53, CloudFront and Origin Access Control (P17.03).
 *
 * ACM certificates for CloudFront must live in `us-east-1` regardless of the
 * stack's own region — an AWS product constraint, not a choice this
 * architecture makes; `scripts/infra/check-region.mjs` treats `us-east-1`
 * appearing only via the `aws.us_east_1` provider alias as the one
 * sanctioned exception to ADR-0019.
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
  prefix          = "vyra-${var.environment}"
  has_domain      = var.domain_name != null
  has_signing_key = var.signing_public_key_pem != null

  media_origin_id = "${local.prefix}-media"
  web_origin_id   = "${local.prefix}-web"
  api_origin_id   = "${local.prefix}-api"
}

# ── Origin Access Control ───────────────────────────────────────────────

resource "aws_cloudfront_origin_access_control" "media" {
  name                              = "${local.prefix}-media-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# ── Signed-URL trust (P17.03 AC-4) ─────────────────────────────────────────

resource "aws_cloudfront_public_key" "media" {
  count       = local.has_signing_key ? 1 : 0
  name        = "${local.prefix}-media-signing"
  encoded_key = var.signing_public_key_pem
}

resource "aws_cloudfront_key_group" "media" {
  count = local.has_signing_key ? 1 : 0
  name  = "${local.prefix}-media-signing"
  items = [aws_cloudfront_public_key.media[0].id]
}

# Signed-URL query parameters (`Signature`, `Key-Pair-Id`, `Policy`/`Expires`)
# are part of the cache key, so one signed URL's cached response can never be
# served against a different signature or expiry (P17.03 AC-4).
resource "aws_cloudfront_cache_policy" "media" {
  name        = "${local.prefix}-media"
  default_ttl = 300
  min_ttl     = 0
  max_ttl     = 3600

  parameters_in_cache_key_and_forwarded_to_origin {
    cookies_config {
      cookie_behavior = "none"
    }
    headers_config {
      header_behavior = "none"
    }
    query_strings_config {
      query_string_behavior = "all"
    }
    enable_accept_encoding_gzip   = true
    enable_accept_encoding_brotli = true
  }
}

# ── ACM (us-east-1) + Route53 — only once a real domain exists ────────────

resource "aws_route53_zone" "this" {
  count = local.has_domain ? 1 : 0
  name  = var.domain_name
  tags  = merge(var.tags, { Name = var.domain_name })
}

resource "aws_acm_certificate" "this" {
  count             = local.has_domain ? 1 : 0
  provider          = aws.us_east_1
  domain_name       = var.domain_name
  validation_method = "DNS"
  tags              = var.tags

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "cert_validation" {
  for_each = local.has_domain ? {
    for dvo in aws_acm_certificate.this[0].domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      record = dvo.resource_record_value
      type   = dvo.resource_record_type
    }
  } : {}

  zone_id = aws_route53_zone.this[0].zone_id
  name    = each.value.name
  type    = each.value.type
  records = [each.value.record]
  ttl     = 60
}

resource "aws_acm_certificate_validation" "this" {
  count                   = local.has_domain ? 1 : 0
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.this[0].arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# ── CloudFront distribution ────────────────────────────────────────────────

resource "aws_cloudfront_distribution" "this" {
  enabled     = true
  comment     = local.prefix
  price_class = "PriceClass_100"
  aliases     = local.has_domain ? [var.domain_name] : []

  origin {
    domain_name              = var.media_bucket_domain
    origin_id                = local.media_origin_id
    origin_access_control_id = aws_cloudfront_origin_access_control.media.id
  }

  # aws-topology.md §2 — "everything else → compute origin", split by path
  # into web and api behaviors below because both processes share one host
  # on distinct ports (P17.08).
  #
  # HTTP to the origin is a deliberate MVP simplification: the viewer-facing
  # connection (below) is the TLS boundary P17.03 AC-2 requires; provisioning
  # a certificate onto the EC2 host itself is unnecessary complexity this
  # lean baseline does not need yet.
  origin {
    domain_name = var.compute_origin_dns
    origin_id   = local.web_origin_id
    custom_origin_config {
      http_port              = var.compute_web_port
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  origin {
    domain_name = var.compute_origin_dns
    origin_id   = local.api_origin_id
    custom_origin_config {
      http_port              = var.compute_api_port
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  default_cache_behavior {
    target_origin_id       = local.web_origin_id
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_disabled.id
  }

  # P17.03 AC-1 — "/_next static assets... → S3 via OAC". Not yet populated
  # by any upload pipeline (that is app-level, P15+); provisioned ahead of
  # use like the rest of this epic's resources.
  ordered_cache_behavior {
    path_pattern           = "/_next/static/*"
    target_origin_id       = local.media_origin_id
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_optimized.id
  }

  # aws-topology.md §5 — media delivered via signed URL only.
  ordered_cache_behavior {
    path_pattern           = "/media/*"
    target_origin_id       = local.media_origin_id
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = aws_cloudfront_cache_policy.media.id
    trusted_key_groups     = local.has_signing_key ? [aws_cloudfront_key_group.media[0].id] : null
  }

  ordered_cache_behavior {
    path_pattern           = "/api/*"
    target_origin_id       = local.api_origin_id
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_disabled.id
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # P17.03 AC-2 — TLS end-to-end: redirect above, minimum TLS version here,
  # an auto-renewing ACM certificate once a domain exists, the CloudFront
  # default certificate (still TLS 1.2+, still auto-managed by AWS) until
  # then.
  viewer_certificate {
    cloudfront_default_certificate = !local.has_domain
    acm_certificate_arn            = local.has_domain ? aws_acm_certificate_validation.this[0].certificate_arn : null
    ssl_support_method             = local.has_domain ? "sni-only" : null
    minimum_protocol_version       = "TLSv1.2_2021"
  }

  tags = merge(var.tags, { Name = local.prefix })
}

# AWS managed policies — stable IDs, reused rather than re-declared.
data "aws_cloudfront_cache_policy" "caching_disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_route53_record" "root" {
  count   = local.has_domain ? 1 : 0
  zone_id = aws_route53_zone.this[0].zone_id
  name    = var.domain_name
  type    = "A"
  alias {
    name                   = aws_cloudfront_distribution.this.domain_name
    zone_id                = aws_cloudfront_distribution.this.hosted_zone_id
    evaluate_target_health = false
  }
}

# ── The one bucket policy for the media bucket (merged with infra/modules/s3's
# baseline — AWS permits only one policy document per bucket) ─────────────

data "aws_iam_policy_document" "media_final" {
  source_policy_documents = [var.media_bucket_policy_baseline_json]

  statement {
    sid    = "AllowCloudFrontOAC"
    effect = "Allow"
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    actions   = ["s3:GetObject"]
    resources = ["${var.media_bucket_arn}/*"]
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.this.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "media" {
  bucket = var.media_bucket
  policy = data.aws_iam_policy_document.media_final.json
}
