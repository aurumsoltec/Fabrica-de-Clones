data "aws_iam_policy_document" "leaky" {
  statement {
    effect    = "Allow"
    actions   = ["s3:GetObject"]
    resources = ["arn:aws:s3:::vyra-production-media/*"]
  }
}
