import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkScalabilityGate } from '../../scripts/infra/check-scalability-gate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.01 AC-6 / G6 — scalability-gate promotion check', () => {
  it('EX-P17-07: a seeded ALB fails, citing gate G-A', () => {
    const { ok, violations } = checkScalabilityGate(join(FIXTURES, 'scalability-violation-alb'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.type === 'aws_lb' && v.gate === 'G-A')).toBe(true);
  });

  it('a seeded ElastiCache cluster fails, citing gate G-E (ADR-0026)', () => {
    const { ok, violations } = checkScalabilityGate(join(FIXTURES, 'scalability-violation-elasticache'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.type === 'aws_elasticache_cluster' && v.gate === 'G-E')).toBe(true);
  });

  it('a seeded EKS cluster fails — Kubernetes has no promotion gate at all', () => {
    const { ok, violations } = checkScalabilityGate(join(FIXTURES, 'scalability-violation-eks'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.type === 'aws_eks_cluster' && v.gate === null)).toBe(true);
  });

  it('a seeded Multi-AZ RDS instance fails, citing gate G-D', () => {
    const { ok, violations } = checkScalabilityGate(join(FIXTURES, 'scalability-violation-multiaz'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.type === 'aws_db_instance' && v.gate === 'G-D')).toBe(true);
  });

  it('a clean fixture (Single-AZ RDS, plain SQS) is green', () => {
    const { ok } = checkScalabilityGate(join(FIXTURES, 'scalability-clean'));
    expect(ok).toBe(true);
  });

  it('the real infra/ tree is green', () => {
    const { ok, violations } = checkScalabilityGate(join(REPO_ROOT, 'infra'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
