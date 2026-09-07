/**
 * Application logging.
 *
 * Replaces scattered `console.log` calls, of which there were 98 across the
 * source — including per-item cart diagnostics on every add and every
 * rehydration, which customers saw in their own browser console and which was
 * noise in the server logs you actually need when something breaks.
 *
 * Two rules:
 *   - `debug` and `info` are dropped in production. They exist for local work.
 *   - `warn` and `error` always emit, as one JSON object per line so a log
 *     drain can index them.
 *
 * Never pass raw request bodies or user records. Log identifiers and outcomes;
 * an object logged here may be retained by a third-party log service.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Structured fields attached to a log line. */
export type LogContext = Record<string, unknown>;

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/**
 * Minimum level that will emit.
 *
 * Production drops debug/info. `LOG_LEVEL` overrides, which is how you turn
 * debug on in a deployed environment without a code change.
 */
function minimumLevel(): number {
  const configured = process.env.LOG_LEVEL as LogLevel | undefined;
  if (configured && configured in LEVEL_RANK) {
    return LEVEL_RANK[configured];
  }
  return process.env.NODE_ENV === 'production'
    ? LEVEL_RANK.warn
    : LEVEL_RANK.debug;
}

/** Reduce an unknown thrown value to something safe and useful to log. */
function describeError(error: unknown): LogContext {
  if (error instanceof Error) {
    return {
      error: error.message,
      errorName: error.name,
      // Stacks are useful but noisy; keep them out of production lines, where
      // Sentry already has the full trace.
      ...(process.env.NODE_ENV === 'production' ? {} : { stack: error.stack }),
    };
  }
  return { error: String(error) };
}

function emit(level: LogLevel, msg: string, context?: LogContext): void {
  if (LEVEL_RANK[level] < minimumLevel()) return;

  const line = JSON.stringify({
    level,
    msg,
    timestamp: new Date().toISOString(),
    ...context,
  });

  // console.error for warn/error so they land on stderr, where most log
  // collectors separate them by default.
  if (level === 'error' || level === 'warn') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  /** Local development detail. Dropped in production. */
  debug(msg: string, context?: LogContext): void {
    emit('debug', msg, context);
  },

  /** Notable but expected events. Dropped in production. */
  info(msg: string, context?: LogContext): void {
    emit('info', msg, context);
  },

  /** Something recoverable that a human may want to know about. */
  warn(msg: string, context?: LogContext): void {
    emit('warn', msg, context);
  },

  /**
   * A failure. Pass the thrown value as `error` and it is reduced to a message
   * (plus a stack outside production) rather than logged whole.
   */
  error(msg: string, error?: unknown, context?: LogContext): void {
    emit('error', msg, {
      ...context,
      ...(error === undefined ? {} : describeError(error)),
    });
  },
};
