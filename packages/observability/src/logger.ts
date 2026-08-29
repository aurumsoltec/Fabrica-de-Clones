import { currentCorrelation } from './correlation';
import { redact, REDACTED, type RedactableFields } from './redaction';

/**
 * Structured logger (architecture.md §2.2).
 *
 * One JSON object per line, so a log aggregator never has to parse prose.
 *
 * FF-20 ("logs never contain sensitive material") is proved here: every field
 * passes through `redact` (`./redaction.ts`) before it is serialised, and an
 * Error's stack is never included in the message field.
 */

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const SEVERITY: Record<LogLevel, number> = {
  fatal: 60,
  error: 50,
  warn: 40,
  info: 30,
  debug: 20,
  trace: 10,
};

export { REDACTED };

export type LogFields = RedactableFields;

export interface LoggerOptions {
  level?: LogLevel;
  /** Process name, e.g. `worker-ai`. */
  service: string;
  /** `observability.md` §1 mandatory field — the running environment. */
  env?: string;
  /** cicd.md §3 — the running commit SHA travels with every line. */
  commitSha?: string;
  /** Injected in tests. Defaults to stdout. */
  sink?: (line: string) => void;
  /** Injected in tests for deterministic timestamps. */
  clock?: () => string;
}

export interface Logger {
  fatal(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  debug(message: string, fields?: LogFields): void;
  trace(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export function createLogger(options: LoggerOptions): Logger {
  const level = options.level ?? 'info';
  const threshold = SEVERITY[level];
  const sink = options.sink ?? ((line: string) => process.stdout.write(`${line}\n`));
  const clock = options.clock ?? (() => new Date().toISOString());

  const make = (bindings: LogFields): Logger => {
    const emit = (logLevel: LogLevel, message: string, fields?: LogFields) => {
      if (SEVERITY[logLevel] < threshold) return;

      const correlation = currentCorrelation();
      const merged = redact({ ...bindings, ...fields });
      // `observability.md` §1's mandatory-field set: `module` and `event` are
      // required on every record. `module` is whatever the call site bound
      // (a child logger scoped to e.g. a workflow module) or the process
      // name; `event` mirrors `msg` — the human message already reads as an
      // event name throughout this codebase ('worker started', 'shutdown
      // requested') — so no call site needs to change to satisfy it.
      const line = {
        time: clock(),
        timestamp: clock(),
        level: logLevel,
        service: options.service,
        ...(options.env ? { env: options.env } : {}),
        ...(options.commitSha ? { commitSha: options.commitSha } : {}),
        ...(correlation ? { correlationId: correlation.correlationId, requestId: correlation.requestId ?? correlation.correlationId } : {}),
        ...(correlation?.causationId ? { causationId: correlation.causationId } : {}),
        module: (merged.module as string | undefined) ?? options.service,
        event: message,
        msg: message,
        ...merged,
      };
      sink(JSON.stringify(line));
    };

    return {
      fatal: (m, f) => emit('fatal', m, f),
      error: (m, f) => emit('error', m, f),
      warn: (m, f) => emit('warn', m, f),
      info: (m, f) => emit('info', m, f),
      debug: (m, f) => emit('debug', m, f),
      trace: (m, f) => emit('trace', m, f),
      child: (extra) => make({ ...bindings, ...extra }),
    };
  };

  return make({});
}
