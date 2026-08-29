/**
 * One ECR repository per process per environment (P17.09 AC-2/AC-6).
 *
 * Images are tagged by commit SHA (`<service>:<sha>`) by the CI pipeline, not
 * by this module; `image_tag_mutability = "IMMUTABLE"` makes a SHA tag
 * un-overwritable by construction, which is what makes rollback (P17.08
 * AC-4) trustworthy — a tag can never come to mean two different images.
 */

locals {
  prefix = "vyra-${var.environment}"
}

resource "aws_ecr_repository" "process" {
  for_each = toset(var.processes)

  name                 = "${local.prefix}-${each.key}"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
  }

  tags = merge(var.tags, { Name = "${local.prefix}-${each.key}" })
}

# Retain enough SHA-tagged images that a rollback target always exists
# (P17.08 AC-4) without keeping every image forever.
resource "aws_ecr_lifecycle_policy" "process" {
  for_each   = aws_ecr_repository.process
  repository = each.value.name

  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Keep the most recent ${var.retained_image_count} images"
        selection = {
          tagStatus   = "any"
          countType   = "imageCountMoreThan"
          countNumber = var.retained_image_count
        }
        action = { type = "expire" }
      }
    ]
  })
}
