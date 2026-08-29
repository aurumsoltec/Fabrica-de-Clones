import { describe, it, expect } from 'vitest';
import { runSmoke, CHECKS } from '../../scripts/deploy/lib/smoke.mjs';

const jsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe('P17.11 AC-2 — smoke check registry', () => {
  it('declares one check per architecture.md §2.1 process', () => {
    expect(CHECKS.map((c) => c.id)).toEqual([
      'api-health',
      'web-health',
      'worker-ai-running',
      'worker-media-running',
      'worker-social-running',
    ]);
  });

  it('every check names the epic that owns it, so later epics append rather than rewrite', () => {
    for (const check of CHECKS) {
      expect(check.owner).toMatch(/^P\d+\.\d+$/);
    }
  });

  it('passes when every health endpoint is 200/ok and every worker is running', async () => {
    const fetchFn = async (url) =>
      url.includes('3001') ? jsonResponse(200, { status: 'ok' }) : jsonResponse(200, { status: 'ok', process: 'web' });
    const run = () => ({ status: 0, stdout: 'running\n', stderr: '' });

    const { ok, results } = await runSmoke({ fetchFn, run });
    expect(ok).toBe(true);
    expect(results).toHaveLength(5);
  });

  it('EX-P17-06 precondition: a red api health check fails the whole smoke stage', async () => {
    const fetchFn = async (url) =>
      url.includes('3001') ? jsonResponse(500, { status: 'error' }) : jsonResponse(200, { status: 'ok' });
    const run = () => ({ status: 0, stdout: 'running\n', stderr: '' });

    const { ok, results } = await runSmoke({ fetchFn, run });
    expect(ok).toBe(false);
    expect(results.find((r) => r.id === 'api-health').ok).toBe(false);
  });

  it('a worker container that is not running fails its check', async () => {
    const fetchFn = async () => jsonResponse(200, { status: 'ok' });
    const run = (cmd, args) => (args.includes('vyra-worker-media-1') ? { status: 0, stdout: 'exited\n', stderr: '' } : { status: 0, stdout: 'running\n', stderr: '' });

    const { ok, results } = await runSmoke({ fetchFn, run });
    expect(ok).toBe(false);
    expect(results.find((r) => r.id === 'worker-media-running').ok).toBe(false);
  });
});
