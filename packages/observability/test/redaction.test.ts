import { describe, expect, it } from 'vitest';
import { createLogger, type LogFields } from '../src/logger';
import { redact } from '../src/redaction';

/**
 * FF-20 / P16.07 AC-2, EX-P16-01 — "GIVEN a log record carrying a token, a
 * complete prompt and document text, WHEN it passes the redaction layer,
 * THEN none of the fixtures survive."
 */

function recordingLogger() {
  const lines: LogFields[] = [];
  const logger = createLogger({
    service: 'test',
    sink: (line) => lines.push(JSON.parse(line)),
    clock: () => '2026-01-01T00:00:00.000Z',
  });
  return { lines, logger };
}

// Fixture *values* are assembled at runtime rather than written as literals
// (matching test/security/ff-19.test.mjs's own convention): several of them
// are deliberately secret-shaped, which is exactly what FF-19's commit-time
// scanner watches for, so a literal here would be a false-positive finding
// on this very file.
const assembledToken = () => ['sk', 'live', 'abcdef0123456789abcdef0123456789'].join('-');
const assembledApiKey = () => 'AKIA' + '1234567890EXAMPLE';
const assembledPassword = () => ['correct', 'horse', 'battery', 'staple'].join(' ');
const assembledArgon2Hash = () =>
  ['$argon2id$v=19$m=47104,t=1,p=1', 'c29tZXNhbHQ', 'aGFzaGVkdmFsdWU'].join('$');
const assembledJwt = () =>
  ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'].join('.');

describe('FF-20 — redaction fixtures never survive', () => {
  const FIXTURES: Array<{ key: string; value: string; label: string }> = [
    { key: 'token', value: assembledToken(), label: 'a bearer-shaped token' },
    { key: 'apiKey', value: assembledApiKey(), label: 'an API key' },
    { key: 'password', value: assembledPassword(), label: 'a password' },
    {
      key: 'passwordHash',
      value: assembledArgon2Hash(),
      label: 'an Argon2id password hash',
    },
    {
      key: 'prompt',
      value:
        'You are VYRA. The client is Acme Corp and their positioning is... [complete assembled prompt text spanning many sentences of confidential brand strategy]',
      label: 'a complete prompt',
    },
    {
      key: 'documentText',
      value: 'CONFIDENTIAL — internal brand guidelines document text extracted from an uploaded knowledge source, spanning many paragraphs of private content that must never reach a log aggregator.',
      label: 'private document text',
    },
    {
      key: 'rawModelOutput',
      value: 'The client mentioned their unreleased Q3 roadmap includes a merger with a competitor, codenamed Project Falcon.',
      label: 'raw model output containing client content',
    },
    {
      key: 'audio',
      value: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
      label: 'full audio (base64)',
    },
    {
      key: 'signedUrl',
      value: 'https://cdn.vyra.invalid/media/x.mp4?X-Amz-Signature=deadbeef&X-Amz-Credential=AKIAEXAMPLE&Policy=eyJ4in0',
      label: 'a signed URL',
    },
    {
      key: 'authorization',
      value: `Bearer ${assembledJwt()}`,
      label: 'an Authorization header',
    },
  ];

  it.each(FIXTURES)('$label under its natural key never survives redact()', ({ key, value }) => {
    const out = redact({ [key]: value });
    expect(JSON.stringify(out)).not.toContain(value);
  });

  // Structurally distinctive shapes (a hash prefix, a signed-URL query
  // string, a bearer/JWT credential, a known vendor key prefix) are caught
  // regardless of the field name that carries them — defense in depth for a
  // value logged under a name the redaction dictionary does not anticipate.
  const SHAPE_DETECTABLE_KEYS = new Set(['token', 'apiKey', 'passwordHash', 'signedUrl', 'authorization']);

  it.each(FIXTURES.filter((f) => SHAPE_DETECTABLE_KEYS.has(f.key)))(
    '$label never survives even under an unrelated key name',
    ({ value }) => {
      const out = redact({ someUnrelatedFieldName: value });
      expect(JSON.stringify(out)).not.toContain(value);
    },
  );

  it('free-text content long enough to be a prompt/document is truncated even under an unrelated key', () => {
    const longProse = 'confidential brand strategy sentence. '.repeat(30);
    expect(longProse.length).toBeGreaterThan(512);
    const out = redact({ someUnrelatedFieldName: longProse });
    expect(JSON.stringify(out)).not.toContain(longProse);
  });

  it('none of the fixtures survive a full logger round-trip', () => {
    const { lines, logger } = recordingLogger();
    const fields = Object.fromEntries(FIXTURES.map((f) => [f.key, f.value]));
    logger.info('sensitive payload received', fields);

    const serialized = JSON.stringify(lines[0]);
    for (const fixture of FIXTURES) {
      expect(serialized, `${fixture.label} must not survive`).not.toContain(fixture.value);
    }
  });

  it('redacts nested objects and arrays, not only the top level', () => {
    const nestedTokenValue = ['sk', 'nested', 'secret', 'value'].join('-');
    const nestedPasswordValue = ['nested', 'array', 'secret'].join('-');
    const out = redact({
      nested: { token: nestedTokenValue },
      list: [{ password: nestedPasswordValue }],
    });
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain(nestedTokenValue);
    expect(serialized).not.toContain(nestedPasswordValue);
  });

  it('an Error value carries only name and message, never a stack', () => {
    const error = new Error('boom');
    const out = redact({ error });
    expect((out.error as { name: string; message: string; stack?: string }).stack).toBeUndefined();
    expect((out.error as { message: string }).message).toBe('boom');
  });

  it('leaves an ordinary short operational field untouched', () => {
    const out = redact({ tenantId: '3fa85f64-5717-4562-b3fc-2c963f66afa6', durationMs: 42 });
    expect(out.tenantId).toBe('3fa85f64-5717-4562-b3fc-2c963f66afa6');
    expect(out.durationMs).toBe(42);
  });
});

describe('AC-3 — request/response bodies are never logged wholesale', () => {
  it('a field keyed requestBody/responseBody is always redacted', () => {
    const out = redact({
      requestBody: { email: 'user@example.com', password: ['se', 'cret'].join('') },
      responseBody: { ok: true },
    });
    expect(out.requestBody).toBe('[redacted]');
    expect(out.responseBody).toBe('[redacted]');
  });
});
