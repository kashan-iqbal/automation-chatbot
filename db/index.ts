import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "@/db/schema";

const databaseUrl = process.env.DATABASE_URL || "postgresql://placeholder-url";

/**
 * Connection settings, kept in one object so the cached client below can tell
 * when they have been edited.
 */
const settings = {
  // Required by Neon's pooled endpoint, and harmless on the direct one.
  prepare: false,
  /**
   * Measured from here: a cold connect costs ~5.3s on average (TLS and SCRAM
   * each cost round trips on a ~330ms link) while a query on an open
   * connection costs ~300ms. Connections are therefore worth keeping.
   */
  idle_timeout: 0,
  /**
   * Small on purpose. Concurrent handshakes degrade each other badly on this
   * link - measured, the slowest of 3 at once took 13.5s and one of 10 timed
   * out entirely, while a single connect took 5.9s. Capping concurrency is
   * what keeps the tail under the timeout; queries queue behind a warm
   * connection for ~300ms instead.
   */
  max: 2,
  /** Above the measured tail, with the retry in lib/db-retry.ts behind it. */
  connect_timeout: 20,
} as const;

const createClient = () => postgres(databaseUrl, { ...settings });

type Pool = ReturnType<typeof createClient>;
type CachedPool = { client: Pool; signature: string };

/**
 * Next's dev server re-evaluates this module on every edit. Creating a pool at
 * module scope would leave the previous one behind on each hot reload, each
 * still holding connections nothing can reach, so the client is cached on
 * globalThis outside production.
 *
 * The signature is cached with it: without that, editing the settings above
 * would have no effect until the dev server was restarted, because the stale
 * pool would be handed out forever.
 */
const signature = JSON.stringify({ databaseUrl, ...settings });

const globalForDb = globalThis as unknown as {
  __orbitDbPool?: unknown;
  /** Written by an earlier version of this file, which cached a bare client. */
  __orbitDb?: unknown;
};

/** Closes a pool without caring what shape the cache was left in. */
function retire(candidate: unknown) {
  const end = (candidate as { end?: unknown })?.end;
  if (typeof end !== "function") return;

  try {
    void Promise.resolve(
      (candidate as Pool).end({ timeout: 5 })
    ).catch(() => {});
  } catch {
    // Already closing, or not a pool after all.
  }
}

/**
 * Reads the cache defensively.
 *
 * A hot reload can hand this module a value written by a *previous version of
 * itself*, in whatever shape that version used. Anything unrecognised is
 * retired and ignored rather than trusted - assuming the current shape is what
 * threw "Cannot read properties of undefined (reading 'end')".
 */
function readCache(): CachedPool | null {
  const cached = globalForDb.__orbitDbPool;

  if (!cached || typeof cached !== "object") return null;

  const record = cached as Partial<CachedPool>;
  if (typeof record.signature !== "string" || !record.client) {
    retire(record.client ?? cached);
    globalForDb.__orbitDbPool = undefined;
    return null;
  }

  return record as CachedPool;
}

// The old key held a bare client. Close it once and clear it.
if (globalForDb.__orbitDb) {
  retire(globalForDb.__orbitDb);
  globalForDb.__orbitDb = undefined;
}

const cached = readCache();

if (cached && cached.signature !== signature) {
  // Settings changed on a hot reload: retire the old pool rather than leak it.
  retire(cached.client);
  globalForDb.__orbitDbPool = undefined;
}

const client =
  cached && cached.signature === signature ? cached.client : createClient();

if (process.env.NODE_ENV !== "production") {
  globalForDb.__orbitDbPool = { client, signature } satisfies CachedPool;
}

export const db = drizzle({ client, schema });
export * from "@/db/schema";
