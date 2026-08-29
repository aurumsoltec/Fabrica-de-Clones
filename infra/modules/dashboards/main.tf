/**
 * The six dashboards in observability.md §5 (P16.08). Substrate is
 * P17.12's (`infra/modules/observability`); `check-observability-
 * boundary.mjs` forbids a dashboard resource there, same reasoning as the
 * alarms module (`infra/modules/alarms`, P16.02).
 *
 * AC-2 — every metric name referenced below is one `packages/observability/
 * src/metrics.ts`'s `METRIC_CATALOG` declares; the dashboard-inventory
 * check (`scripts/infra/check-dashboard-inventory.mjs`) parses this file's
 * widget metric arrays and cross-checks each custom-namespace name against
 * that catalog, so a name invented here without a matching emitter fails
 * the same way an invented alarm metric would.
 *
 * AC-4 — no target line is drawn for any success metric (prd.md §11, OQ-03):
 * every widget below is a plain time series, never an annotation.
 */

locals {
  prefix = "vyra-${var.environment}"
  ns     = var.metric_namespace
}

resource "aws_cloudwatch_dashboard" "pipeline_health" {
  dashboard_name = "${local.prefix}-pipeline-health"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric", x = 0, y = 0, width = 24, height = 6
        properties = {
          title = "Generation attempts — started / succeeded / failed"
          view  = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [
            [local.ns, "generation.attempt.started.count"],
            [local.ns, "generation.attempt.succeeded.count"],
            [local.ns, "generation.attempt.failed.count"],
          ]
        }
      },
      {
        type = "metric", x = 0, y = 6, width = 24, height = 6
        properties = {
          title = "Ingestion — pending / retrying / succeeded / failed"
          view  = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [
            [local.ns, "ingestion.pending.count"],
            [local.ns, "ingestion.retrying.count"],
            [local.ns, "ingestion.succeeded.count"],
            [local.ns, "ingestion.failed.count"],
          ]
        }
      },
      {
        type = "metric", x = 0, y = 12, width = 24, height = 6
        properties = {
          title = "Queue ages (SEARCH — every queue, aws-topology.md §6)"
          view  = "timeSeries", stacked = false, period = 60, stat = "Maximum"
          metrics = [
            [{ expression = "SEARCH('{AWS/SQS,QueueName} MetricName=\"ApproximateAgeOfOldestMessage\" QueueName=\"${local.prefix}-*\"', 'Maximum', 60)", label = "oldest-message-age" }],
          ]
        }
      },
    ]
  })
}

resource "aws_cloudwatch_dashboard" "provider_health" {
  dashboard_name = "${local.prefix}-provider-health"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric", x = 0, y = 0, width = 24, height = 6
        properties = {
          title   = "Provider call latency (p95)"
          view    = "timeSeries", stacked = false, period = 300, stat = "p95"
          metrics = [[local.ns, "provider.call.duration_ms"]]
        }
      },
      {
        type = "metric", x = 0, y = 6, width = 12, height = 6
        properties = {
          title   = "Provider call errors"
          view    = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [[local.ns, "provider.call.error.count"]]
        }
      },
      {
        type = "metric", x = 12, y = 6, width = 12, height = 6
        properties = {
          title   = "Breaker state (1 = that state observed)"
          view    = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [[local.ns, "provider.breaker.state"]]
        }
      },
      {
        type = "metric", x = 0, y = 12, width = 24, height = 6
        properties = {
          title = "Provider balance — web_studio / api (never summed, GATE-HG03)"
          view  = "timeSeries", stacked = false, period = 3600, stat = "Maximum"
          metrics = [
            [local.ns, "provider.balance.amount_micros", "vendor", "heygen", "kind", "web_studio"],
            [local.ns, "provider.balance.amount_micros", "vendor", "heygen", "kind", "api"],
          ]
        }
      },
    ]
  })
}

resource "aws_cloudwatch_dashboard" "commercial" {
  dashboard_name = "${local.prefix}-commercial"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "text", x = 0, y = 0, width = 24, height = 2
        properties = {
          markdown = "**Client usage** (usage_ledger_entry, FR-PC01) and **VYRA provider cost** (provider_cost_entry) are separate ledgers, shown separately below — never combined into one number."
        }
      },
      {
        type = "metric", x = 0, y = 2, width = 24, height = 6
        properties = {
          title = "Client usage — reservations held / commits / releases"
          view  = "timeSeries", stacked = false, period = 3600, stat = "Sum"
          metrics = [
            [local.ns, "usage.reservation.held.count"],
            [local.ns, "usage.commit.count"],
            [local.ns, "usage.release.count"],
          ]
        }
      },
      {
        type = "metric", x = 0, y = 8, width = 24, height = 6
        properties = {
          title = "VYRA provider cost — provider_api vs estimated (GATE-COST01: estimated entries are a disclosed gap, not smoothed over)"
          view  = "timeSeries", stacked = true, period = 86400, stat = "Sum"
          metrics = [
            [local.ns, "cost.provider.amount_micros", "source", "provider_api", { label = "provider_api (confirmed)" }],
            [local.ns, "cost.provider.amount_micros", "source", "estimated", { label = "estimated (GATE-COST01)" }],
          ]
        }
      },
    ]
  })
}

resource "aws_cloudwatch_dashboard" "platform" {
  dashboard_name = "${local.prefix}-platform"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "text", x = 0, y = 0, width = 24, height = 3
        properties = {
          # AC-5 — the SLO recorded explicitly, with window and breach
          # action; NFR-05 recorded as a maturity target explicitly out of
          # MVP scope, with no alarm defined against it (closes debt D-05).
          markdown = join("\n", [
            "**Availability SLO (NFR-04, initial target): >= 99.5%**, measured over a rolling 30-day window. Breach action: incident review per `scalability-gates.md` §1 (\"Availability < 99.5% -> incident review\"), not an automated remediation.",
            "",
            "**NFR-05 (>= 99.9%) is a maturity target, explicitly out of MVP scope. No alarm is defined against it** — an SLO nobody has committed to is an alarm nobody will answer.",
          ])
        }
      },
      {
        type = "metric", x = 0, y = 3, width = 12, height = 6
        properties = {
          title = "Compute CPU / RDS CPU"
          view  = "timeSeries", stacked = false, period = 300, stat = "Average"
          metrics = [
            ["AWS/EC2", "CPUUtilization", "InstanceId", var.ec2_instance_id],
            ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", var.rds_identifier],
          ]
        }
      },
      {
        type = "metric", x = 12, y = 3, width = 12, height = 6
        properties = {
          title = "Compute memory / disk (CWAgent)"
          view  = "timeSeries", stacked = false, period = 300, stat = "Average"
          metrics = [
            ["CWAgent", "mem_used_percent", "InstanceId", var.ec2_instance_id],
            ["CWAgent", "disk_used_percent", "InstanceId", var.ec2_instance_id],
          ]
        }
      },
      {
        type = "metric", x = 0, y = 9, width = 12, height = 6
        properties = {
          title   = "RDS connections"
          view    = "timeSeries", stacked = false, period = 300, stat = "Average"
          metrics = [["AWS/RDS", "DatabaseConnections", "DBInstanceIdentifier", var.rds_identifier]]
        }
      },
      {
        type = "metric", x = 12, y = 9, width = 12, height = 6
        properties = {
          title = "API P95 latency (read / write)"
          view  = "timeSeries", stacked = false, period = 300, stat = "p95"
          metrics = [
            [local.ns, "api.request.duration_ms", "routeClass", "read"],
            [local.ns, "api.request.duration_ms", "routeClass", "write"],
          ]
        }
      },
    ]
  })
}

resource "aws_cloudwatch_dashboard" "security" {
  dashboard_name = "${local.prefix}-security"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric", x = 0, y = 0, width = 12, height = 6
        properties = {
          title = "Auth login outcomes / lockouts"
          view  = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [
            [local.ns, "auth.login.count", "outcome", "success"],
            [local.ns, "auth.login.count", "outcome", "failure"],
            [local.ns, "auth.lockout.count"],
          ]
        }
      },
      {
        type = "metric", x = 12, y = 0, width = 12, height = 6
        properties = {
          title   = "Authorization denials (API 403s)"
          view    = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [[local.ns, "api.request.error.count", "statusCode", "403"]]
        }
      },
      {
        type = "metric", x = 0, y = 6, width = 24, height = 6
        properties = {
          title   = "Secret scan findings (FF-19, published by CI)"
          view    = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [[local.ns, "security.secret_scan_finding.count"]]
        }
      },
    ]
  })
}

resource "aws_cloudwatch_dashboard" "governance" {
  dashboard_name = "${local.prefix}-governance"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric", x = 0, y = 0, width = 12, height = 6
        properties = {
          title   = "Active Digital Twins"
          view    = "timeSeries", stacked = false, period = 3600, stat = "Maximum"
          metrics = [[local.ns, "identity.twin.active.count"]]
        }
      },
      {
        type = "metric", x = 12, y = 0, width = 12, height = 6
        properties = {
          title   = "Revocations by subject type"
          view    = "timeSeries", stacked = false, period = 3600, stat = "Sum"
          metrics = [[local.ns, "identity.revocation.count"]]
        }
      },
      {
        type = "metric", x = 0, y = 6, width = 24, height = 6
        properties = {
          title   = "Consent revocation propagation failures"
          view    = "timeSeries", stacked = false, period = 300, stat = "Sum"
          metrics = [[local.ns, "identity.propagation_failure.count"]]
        }
      },
    ]
  })
}
