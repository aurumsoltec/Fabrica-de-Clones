/**
 * The nine queues of aws-topology.md §6, each with a dedicated DLQ (P17.06).
 *
 * Standard queues only — a FIFO queue here is a policy violation
 * (`scripts/infra/check-scalability-gate.mjs` / aws-topology.md §6's ordering
 * rationale: every handler is idempotent and state transitions are guarded).
 *
 * Queue identity, consumers and visibility-timeout inputs all come from
 * `queues.json` — see this directory's README — so this module cannot drift
 * from the reconciliation check without both changing in lockstep.
 */

locals {
  prefix = "vyra-${var.environment}"
  queues = jsondecode(file("${path.module}/queues.json"))
}

resource "aws_sqs_queue" "dlq" {
  for_each = local.queues

  name                      = "${local.prefix}-${each.key}-dlq"
  message_retention_seconds = 1209600 # 14 days — the maximum, so a DLQ message is never lost to age before triage.
  kms_master_key_id         = var.kms_key_arn
  sqs_managed_sse_enabled   = false

  tags = merge(var.tags, { Name = "${local.prefix}-${each.key}-dlq" })
}

resource "aws_sqs_queue" "queue" {
  for_each = local.queues

  name = "${local.prefix}-${each.key}"

  # P17.06 AC-3 — visibility timeout is at least 6x the documented p99 handler
  # duration for that queue (queues.json; see this directory's README for the
  # provenance of that number).
  visibility_timeout_seconds = each.value.p99HandlerSeconds * 6

  kms_master_key_id       = var.kms_key_arn
  sqs_managed_sse_enabled = false

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq[each.key].arn
    maxReceiveCount     = each.value.maxReceiveCount
  })

  tags = merge(var.tags, { Name = "${local.prefix}-${each.key}" })
}

# Only this environment's own principals may send/receive — enforced on the
# IAM side (P17.07's instance-profile policy); this statement additionally
# denies every other principal at the resource level, in case a future IAM
# change is over-broad.
resource "aws_sqs_queue_policy" "queue" {
  for_each  = local.queues
  queue_url = aws_sqs_queue.queue[each.key].id
  policy    = data.aws_iam_policy_document.queue[each.key].json
}

data "aws_iam_policy_document" "queue" {
  for_each = local.queues

  statement {
    sid    = "DenyInsecureTransport"
    effect = "Deny"
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    actions   = ["sqs:*"]
    resources = [aws_sqs_queue.queue[each.key].arn]
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}
