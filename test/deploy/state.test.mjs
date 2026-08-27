import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readState, writeState, recordDeploy, recordRollback } from '../../scripts/deploy/lib/state.mjs';

describe('P17.08 AC-4 — the deploy-state ledger', () => {
  it('reads an empty object when no state file exists yet', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vyra-deploy-state-'));
    try {
      expect(readState(join(dir, 'missing.json'))).toEqual({});
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('round-trips through writeState/readState', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vyra-deploy-state-'));
    const path = join(dir, 'nested', 'deploy-state.json');
    try {
      writeState({ api: { current: 'sha1', previous: null } }, path);
      expect(readState(path)).toEqual({ api: { current: 'sha1', previous: null } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('recordDeploy shifts the prior current into previous', () => {
    let state = recordDeploy({}, 'api', 'sha1');
    expect(state.api).toEqual({ current: 'sha1', previous: null });

    state = recordDeploy(state, 'api', 'sha2');
    expect(state.api).toEqual({ current: 'sha2', previous: 'sha1' });
  });

  it('recordRollback swaps current and previous so a rollback is itself reversible', () => {
    const state = { api: { current: 'sha2', previous: 'sha1' } };
    const rolledBack = recordRollback(state, 'api');
    expect(rolledBack.api).toEqual({ current: 'sha1', previous: 'sha2' });
  });

  it('recordRollback is a no-op when there is no previous image', () => {
    const state = { api: { current: 'sha1', previous: null } };
    expect(recordRollback(state, 'api')).toEqual(state);
  });
});
