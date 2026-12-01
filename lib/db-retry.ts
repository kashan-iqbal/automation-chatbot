import "server-only";

/**
 * Retries a database call that failed before it reached the server.
 *
 * Neon suspends an idle compute and the round trip to it is long, so a
 * connection attempt occasionally stalls or is reset. Those failures are not
 * the query's fault and succeed on a second try - without this the user sees
 * a 500 and an empty sidebar for something that would have worked.
 *
 * Only connection-level failures are retried. A constraint violation or a bad
 * query is returned immediately, because repeating it would fail identically.
 */

const TRANSIENT_CODES = new Set([
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "CONNECTION_ENDED",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
]);

/**
 * Whether this failure happened before the query reached the server.
 *
 * Walks the cause chain, because postgres-js wraps the socket error inside a
 * query error. Exported so a route can report "the database is unreachable"
 * instead of blaming whatever it was doing at the time.
 */
export function isTransientDbError(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5 && current; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && TRANSIENT_CODES.has(code)) return true;

    current = (current as { cause?: unknown }).cause;
  }

  return false;
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  // Two attempts, not three: with a 12s connect timeout a third would let a
  // single request hang for the best part of a minute.
  { attempts = 2, baseDelayMs = 300 }: { attempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isTransientDbError(error) || attempt === attempts) throw error;

      const delay = baseDelayMs * 2 ** (attempt - 1);
      console.warn(
        `[db] connection failed (attempt ${attempt}/${attempts}), retrying in ${delay}ms`
      );

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}
