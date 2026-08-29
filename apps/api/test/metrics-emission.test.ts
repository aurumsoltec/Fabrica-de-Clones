import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_BASE_PATH } from '@vyra/contracts';
import { createDatabase } from '@vyra/database';
import { AppModule } from '../src/app.module';

/**
 * P16.01 AC-1 — "Every domain in `observability.md` §3 emits its listed
 * metrics." This is the `api` domain's integration proof: a real HTTP
 * request produces `api.request.count`/`api.request.duration_ms` (and, for
 * an error response, `api.request.error.count`), each a valid CloudWatch EMF
 * line under the configured namespace.
 */

const testDatabase = createDatabase({
  url: 'postgres://user:pass@127.0.0.1:5432/vyra_development',
  role: 'vyra_app',
});

let app: INestApplication;
let baseUrl: string;

beforeAll(async () => {
  const base = AppModule.register({
    commitSha: 'metricssha01',
    metricNamespace: 'Vyra/Test',
    database: testDatabase,
  });
  app = await NestFactory.create(base, { logger: false });
  await app.listen(0, '127.0.0.1');
  baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
}, 60_000);

afterAll(async () => {
  await app?.close();
  await testDatabase.close();
});

function captureEmfLines(): { lines: () => Array<Record<string, unknown>>; restore: () => void } {
  const raw: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    raw.push(String(chunk));
    return true;
  });
  return {
    lines: () =>
      raw
        .map((line) => {
          try {
            return JSON.parse(line) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .filter((parsed): parsed is Record<string, unknown> => parsed !== null && '_aws' in parsed),
    restore: () => spy.mockRestore(),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('P16.01 — the api metric domain emits under real exercise', () => {
  it('a successful GET emits api.request.count and api.request.duration_ms, never an error count', async () => {
    const capture = captureEmfLines();
    const response = await fetch(`${baseUrl}${API_BASE_PATH}/health`);
    expect(response.status).toBe(200);
    // response.on('finish') fires asynchronously relative to the client
    // observing the response; give the event loop one tick.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const lines = capture.lines();
    capture.restore();

    expect(lines.some((l) => 'api.request.count' in l)).toBe(true);
    expect(lines.some((l) => 'api.request.duration_ms' in l)).toBe(true);
    expect(lines.some((l) => 'api.request.error.count' in l)).toBe(false);

    const countLine = lines.find((l) => 'api.request.count' in l);
    expect(countLine).toBeDefined();
    expect(countLine!.routeClass).toBe('read');
    const aws = countLine!._aws as { CloudWatchMetrics: Array<{ Namespace: string }> };
    expect(aws.CloudWatchMetrics[0]?.Namespace).toBe('Vyra/Test');
  });

  it('a 404 response emits api.request.error.count dimensioned by statusCode', async () => {
    const capture = captureEmfLines();
    const response = await fetch(`${baseUrl}${API_BASE_PATH}/__no-such-route`);
    expect(response.status).toBe(404);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const lines = capture.lines();
    capture.restore();

    const errorLine = lines.find((l) => 'api.request.error.count' in l);
    expect(errorLine).toBeDefined();
    expect(errorLine!.statusCode).toBe('404');
  });
});
