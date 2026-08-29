resource "aws_s3_bucket" "unencrypted" {
  bucket = "seeded-violation"
}

resource "aws_s3_bucket_public_access_block" "unencrypted" {
  bucket                  = aws_s3_bucket.unencrypted.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "unencrypted" {
  bucket = aws_s3_bucket.unencrypted.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}
