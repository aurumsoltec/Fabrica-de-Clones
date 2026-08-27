/**
 * CI stage 10 — `smoke` (cicd.md §1, P17.11 AC-2). Runs on the target host
 * immediately after `deploy`. At this wave the critical path is the
 * health/readiness surface of the five architecture.md §2.1 processes —
 * everything a later epic's smoke check needs is appended to `CHECKS` below
 * by that epic, per a registry naming which epic owns which check, so this
 * file is extended rather than re-authored each time.
 *
 * `fetchFn` and `run` are injected so this is testable without a live host.
 */

/** @type {Array<{id: string, owner: string, run: (ctx: object) => Promise<{ok: boolean, detail?: string}>}>} */
export const CHECKS = [
  {
    id: 'api-health',
    owner: 'P1.08',
    run: async ({ fetchFn }) => {
      const res = await fetchFn('http://127.0.0.1:3001/api/v1/health');
      if (!res.ok) return { ok: false, detail: `status ${res.status}` };
      const body = await res.json();
      return { ok: body.status === 'ok', detail: JSON.stringify(body) };
    },
  },
  {
    id: 'web-health',
    owner: 'P1.02',
    run: async ({ fetchFn }) => {
      const res = await fetchFn('http://127.0.0.1:3000/api/health');
      if (!res.ok) return { ok: false, detail: `status ${res.status}` };
      const body = await res.json();
      return { ok: body.status === 'ok', detail: JSON.stringify(body) };
    },
  },
  ...['worker-ai', 'worker-media', 'worker-social'].map((service) => ({
    id: `${service}-running`,
    owner: 'P1.09',
    run: async ({ run }) => {
      const result = run('docker', ['inspect', '--format', '{{.State.Status}}', `vyra-${service}-1`]);
      const status = result.stdout.trim();
      return { ok: status === 'running', detail: status || result.stderr };
    },
  })),
];

export async function runSmoke({ fetchFn, run, checks = CHECKS }) {
  const results = [];
  for (const check of checks) {
    let outcome;
    try {
      outcome = await check.run({ fetchFn, run });
    } catch (error) {
      outcome = { ok: false, detail: String(error) };
    }
    results.push({ id: check.id, owner: check.owner, ...outcome });
  }
  return { ok: results.every((r) => r.ok), results };
}
