import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW_PATH = join(ROOT, '.github', 'workflows', 'infra.yml');
const source = readFileSync(WORKFLOW_PATH, 'utf8');
const workflow = parse(source);

describe('P17.01 AC-4 — the infra CI lane', () => {
  it('parses as valid YAML with the four expected jobs', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['fmt-validate', 'plan', 'apply', 'drift']);
  });

  it('runs fmt, validate and the static policy gate with no AWS credential', () => {
    const job = workflow.jobs['fmt-validate'];
    expect(job.permissions).toBeUndefined(); // inherits the workflow-level contents:read only
    const commands = job.steps.map((s) => s.run).filter(Boolean).join('\n');
    expect(commands).toContain('terraform fmt -check');
    expect(commands).toContain('terraform validate');
    expect(commands).toContain('pnpm infra:check');
    expect(commands).not.toMatch(/terraform (plan|apply)\b/);
  });

  it('plan runs on every pull request, across all three environments, and never applies', () => {
    const job = workflow.jobs.plan;
    expect(job.if).toContain('pull_request');
    expect(job.strategy.matrix.environment).toEqual(['development', 'staging', 'production']);
    const commands = JSON.stringify(job.steps);
    expect(commands).toContain('terraform plan');
    expect(commands).not.toMatch(/terraform apply\b/);
  });

  it('plan and drift authenticate via OIDC to a per-environment role, never a stored AWS key secret', () => {
    for (const id of ['plan', 'apply', 'drift']) {
      const job = workflow.jobs[id];
      expect(job.permissions).toMatchObject({ 'id-token': 'write' });
      const usesOidc = job.steps.some((s) => String(s.uses ?? '').startsWith('aws-actions/configure-aws-credentials'));
      expect(usesOidc, `${id} must use aws-actions/configure-aws-credentials`).toBe(true);
    }
    expect(source).not.toMatch(/secrets\.(AWS|DEPLOY|ECR)_[A-Z_]*ROLE/);
    expect(source).not.toMatch(/AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY/);
  });

  it('apply runs only on a push to main or a manual workflow_dispatch requesting apply — never on a pull request', () => {
    const job = workflow.jobs.apply;
    expect(job.if).toContain('refs/heads/main');
    expect(job.if).toContain('workflow_dispatch');
    expect(job.if).not.toContain('pull_request');
  });

  it('workflow_dispatch lets an operator choose the environment and the action (plan vs apply)', () => {
    const inputs = workflow.on.workflow_dispatch.inputs;
    expect(inputs.environment.options).toEqual(['development', 'staging', 'production']);
    expect(inputs.action.options).toEqual(['plan', 'apply']);
    expect(inputs.action.default).toBe('plan'); // the safe default
  });

  it('EX-P17-02: the drift job runs on a schedule and fails on any plan diff (detailed-exitcode)', () => {
    expect(workflow.on).toHaveProperty('schedule');
    const job = workflow.jobs.drift;
    expect(job.if).toContain('schedule');
    const commands = job.steps.map((s) => s.run).filter(Boolean).join('\n');
    expect(commands).toContain('-detailed-exitcode');
    expect(commands).toContain('Drift detected');
  });
});
