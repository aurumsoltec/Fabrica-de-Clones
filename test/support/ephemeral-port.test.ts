/**
 * ADR-0036 regression coverage — a `vyra-test-pg-p10` container on this
 * exact shared machine failed to bind because an unrelated repository's own
 * test container (`takepay-webhook-test`) already held the fixed port
 * `55434` VYRA's harness assumed was its own. Every `ephemeral-*.ts` harness
 * now asks Docker for an OS-assigned ("ephemeral") host port instead of a
 * hardcoded constant; this is the static proof that none of them regress
 * back to a fixed one, plus a live proof (skipped without a Docker daemon,
 * same convention every harness here already uses) that `discoverHostPort`
 * actually parses what `docker port` prints.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { discoverHostPort } from './harness-lock';

const HARNESS_DIR = join(__dirname);
const DATABASE_HARNESS_DIR = join(__dirname, '..', '..', 'packages', 'database', 'test', 'support');

function harnessSources(): Array<{ file: string; text: string }> {
  const files = [
    ...readdirSync(HARNESS_DIR)
      .filter((f) => f.startsWith('ephemeral-') && f.endsWith('.ts'))
      .map((f) => join(HARNESS_DIR, f)),
    ...readdirSync(DATABASE_HARNESS_DIR)
      .filter((f) => f.startsWith('ephemeral-') && f.endsWith('.ts'))
      .map((f) => join(DATABASE_HARNESS_DIR, f)),
  ];
  return files.map((file) => ({ file, text: readFileSync(file, 'utf8') }));
}

describe('ADR-0036 — every ephemeral test-container harness binds an OS-assigned port', () => {
  const sources = harnessSources();

  it('the fixture list is not vacuous — it would catch a regression', () => {
    expect(sources.length).toBeGreaterThanOrEqual(6);
  });

  for (const { file, text } of sources) {
    it(`${file.split('/').slice(-1)[0]}: no fixed HOST_PORT constant`, () => {
      expect(text).not.toMatch(/const\s+HOST_PORT\s*=/);
    });

    it(`${file.split('/').slice(-1)[0]}: docker run binds "-p 127.0.0.1:0:<container-port>", never a fixed host port`, () => {
      const publishArgs = [...text.matchAll(/'-p',\s*(?:`|')([^`']+)(?:`|')/g)].map((m) => m[1]);
      expect(publishArgs.length, `${file} has no "-p" docker run argument at all`).toBeGreaterThan(0);
      for (const arg of publishArgs) {
        expect(arg, `${file}'s "-p ${arg}" is not an ephemeral (port 0) bind`).toMatch(/^127\.0\.0\.1:0:\d+$/);
      }
    });
  }
});

describe('ADR-0036 — discoverHostPort parses real "docker port" output', () => {
  const dockerAvailable = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;

  it.skipIf(!dockerAvailable)('reads back the OS-assigned port for a throwaway container', () => {
    const name = `vyra-adr0036-port-test-${process.pid}`;
    spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
    try {
      const run = spawnSync(
        'docker',
        ['run', '-d', '--name', name, '-p', '127.0.0.1:0:9999', 'alpine:3', 'sleep', '30'],
        { encoding: 'utf8' },
      );
      expect(run.status, run.stderr).toBe(0);

      const port = discoverHostPort(name, 9999);
      expect(port).toBeGreaterThan(0);
      expect(port).toBeLessThan(65_536);
      // Never one of the old fixed ports this ADR retires — the whole point.
      expect([55432, 55433, 55434, 55435, 55436, 45566]).not.toContain(port);
    } finally {
      spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
    }
  });
});
