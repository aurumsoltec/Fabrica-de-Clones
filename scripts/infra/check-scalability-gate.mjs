#!/usr/bin/env node
/**
 * P17.01 AC-6 / G6 — a resource on `scalability-gates.md`'s deliberately-
 * absent list fails the plan, citing the gate that would need to fire first.
 *
 * Static, not plan-based: `aws-topology.md` §2's forbidden list is a
 * property of the *code*, not of what AWS happens to return, so this scans
 * every `.tf` file directly (EX-P17-07).
 */
import { scanDirectory } from './lib/hcl-scan.mjs';

/**
 * Each entry matches a resource `type` against `test` (default: always, once
 * type matches) and reports `gate` (null when nothing on
 * `scalability-gates.md` ever authorises it — Kubernetes/EKS, EventBridge,
 * service mesh, data-lake services).
 */
const RULES = [
  { type: /^aws_(lb|alb)$/, gate: 'G-A', reason: 'a load balancer before the second EC2 instance' },
  { type: /^aws_lb_target_group$/, gate: 'G-A', reason: 'a load balancer before the second EC2 instance' },
  { type: /^aws_lb_listener$/, gate: 'G-A', reason: 'a load balancer before the second EC2 instance' },
  { type: /^aws_ecs_(cluster|service|task_definition)$/, gate: 'G-B', reason: 'ECS/Fargate before sustained multi-instance operation' },
  {
    type: /^aws_eks_(cluster|node_group|fargate_profile)$/,
    gate: null,
    reason: 'Kubernetes/EKS is deliberately absent (aws-topology.md §2) with no promotion gate defined',
  },
  { type: /^aws_elasticache_(cluster|replication_group|serverless_cache)$/, gate: 'G-E', reason: 'ElastiCache/Redis before a measured need Postgres/SQS cannot serve (ADR-0026)' },
  {
    type: /^aws_(cloudwatch_event_bus|cloudwatch_event_rule|scheduler_schedule|scheduler_schedule_group)$/,
    gate: null,
    reason: 'EventBridge/Scheduler is deliberately absent — scheduling is a PostgreSQL table + dispatcher (ADR-0010)',
  },
  {
    type: /^aws_appmesh_/,
    gate: null,
    reason: 'a service mesh is deliberately absent from the lean baseline',
  },
  {
    type: /^aws_(elasticsearch_domain|opensearch_domain|emr_cluster|glue_catalog_database|lakeformation_|athena_workgroup)/,
    gate: null,
    reason: 'a data-lake service is deliberately absent from the lean baseline',
  },
  { type: /^aws_rds_cluster/, gate: 'G-D', reason: 'an Aurora/Multi-AZ cluster before availability requires it' },
];

function bodyHasMultiAzTrue(body) {
  return /\bmulti_az\s*=\s*true\b/.test(body);
}

/** @returns {{ok: boolean, violations: Array<{file:string,type:string,name:string,gate:string|null,reason:string}>}} */
export function checkScalabilityGate(rootDir) {
  const blocks = scanDirectory(rootDir).filter((b) => b.kind === 'resource');
  const violations = [];

  for (const block of blocks) {
    for (const rule of RULES) {
      if (rule.type.test(block.type)) {
        violations.push({ file: block.file, type: block.type, name: block.name, gate: rule.gate, reason: rule.reason });
      }
    }

    if (block.type === 'aws_db_instance' && bodyHasMultiAzTrue(block.body)) {
      violations.push({
        file: block.file,
        type: block.type,
        name: block.name,
        gate: 'G-D',
        reason: 'Multi-AZ RDS before availability requires it (aws-topology.md §4)',
      });
    }
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const rootDir = process.argv[2] ?? 'infra';
  const { ok, violations } = checkScalabilityGate(rootDir);

  if (ok) {
    console.log(`PASS  scalability-gate — no forbidden resource found under ${rootDir}`);
    process.exit(0);
  }

  console.error(`FAIL  scalability-gate — ${violations.length} forbidden resource(s) found:`);
  for (const v of violations) {
    const gateText = v.gate ? `citing scalability-gates.md gate ${v.gate}` : 'citing scalability-gates.md (no gate ever authorises this)';
    console.error(`  ${v.file}: resource "${v.type}" "${v.name}" — ${v.reason} (${gateText})`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
