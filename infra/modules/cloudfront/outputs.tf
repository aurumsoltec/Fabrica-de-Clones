output "distribution_domain_name" {
  value = aws_cloudfront_distribution.this.domain_name
}

output "distribution_arn" {
  value = aws_cloudfront_distribution.this.arn
}

output "hosted_zone_id" {
  value = local.has_domain ? aws_route53_zone.this[0].zone_id : null
}
