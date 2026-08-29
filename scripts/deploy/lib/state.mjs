/**
 * The deploy-state ledger (P17.08 AC-4 — "previous image tag retained; a
 * rollback command restores it without rebuild").
 *
 * One JSON file per environment, on the compute host, tracking `current` and
 * `previous` image references per service. `readState`/`writeState` take an
 * explicit path so this is testable against a temp file rather than the real
 * `/opt/vyra/deploy-state.json`.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_STATE_PATH = '/opt/vyra/deploy-state.json';

export function readState(path = DEFAULT_STATE_PATH) {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeState(state, path = DEFAULT_STATE_PATH) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 2));
}

/** Record a successful cutover: today's `current` becomes `previous`. */
export function recordDeploy(state, service, image) {
  const prior = state[service]?.current;
  return {
    ...state,
    [service]: {
      current: image,
      previous: prior ?? state[service]?.previous ?? null,
    },
  };
}

/** Record a successful rollback: swap current/previous so rollback is itself reversible. */
export function recordRollback(state, service) {
  const entry = state[service];
  if (!entry?.previous) return state;
  return {
    ...state,
    [service]: { current: entry.previous, previous: entry.current },
  };
}
