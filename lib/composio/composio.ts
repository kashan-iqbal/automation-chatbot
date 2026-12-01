import "server-only";

import { Composio, SessionPreset } from "@composio/core";
import { OpenAIAgentsProvider } from "@composio/openai-agents";
import { eq } from "drizzle-orm";

import { AgentConfig, db } from "@/db";

/** Thrown when the server has no Composio credentials. */
export class MissingComposioKeyError extends Error {
  constructor() {
    super("COMPOSIO_API_KEY is not set.");
    this.name = "MissingComposioKeyError";
  }
}

/**
 * One client per process. The OpenAI Agents provider makes `session.tools()`
 * hand back tools the Agents SDK can execute directly.
 */
let client: Composio<OpenAIAgentsProvider> | null = null;

export function getComposio() {
  if (client) return client;

  const apiKey = process.env.COMPOSIO_API_KEY;
  if (!apiKey) {
    throw new MissingComposioKeyError();
  }

  client = new Composio({
    apiKey,
    provider: new OpenAIAgentsProvider(),
  });

  return client;
}

export const isComposioConfigured = () => Boolean(process.env.COMPOSIO_API_KEY);

type ComposioSession = Awaited<
  ReturnType<ReturnType<typeof getComposio>["sessions"]["create"]>
>;

/** Tools in the shape the Agents SDK expects. */
export type ComposioTools = Awaited<ReturnType<ComposioSession["tools"]>>;

/**
 * Composio identifies the end user, not the agent, so every agent belonging to
 * one person reuses that person's connected accounts.
 */
export const composioUserId = (userEmail: string) => userEmail;

export type AgentSessionInput = {
  agentId: string;
  userEmail: string;
  /** Stored session id, if this agent already has one. */
  sessionId?: string | null;
  /** Toolkit slugs this agent may use. Empty means every connected toolkit. */
  toolkits?: string[];
};

/**
 * A DIRECT_TOOLS session preloads every tool of its toolkits; the router
 * preset does not. `preload.tools === "all"` is how the two are told apart.
 */
function isDirectToolsSession(session: { preload?: { tools?: unknown } }) {
  return session.preload?.tools === "all";
}

export type AgentSessionResult = {
  session: ComposioSession;
  sessionId: string;
  /** True when a new session had to be created. */
  created: boolean;
};

/**
 * Reuses the agent's stored Composio session, or creates one and persists the
 * id so connections survive restarts and later turns of the conversation.
 */
export async function getOrCreateAgentSession({
  agentId,
  userEmail,
  sessionId,
  toolkits = [],
}: AgentSessionInput): Promise<AgentSessionResult> {
  const composio = getComposio();
  const wanted = [...new Set(toolkits.map((slug) => slug.toLowerCase()))].sort();

  // DIRECT_TOOLS preloads every tool of the allowlist, so Composio rejects an
  // empty one: 'preload.tools="all" requires a positive toolkits or tools
  // allowlist'. With nothing connected there is nothing to preload anyway.
  if (wanted.length === 0) {
    throw new NoConnectedToolkitsError();
  }

  if (sessionId) {
    try {
      const existing = await composio.sessions.use(sessionId);

      // Sessions made before DIRECT_TOOLS only expose the six COMPOSIO_* meta
      // tools, so the model has to search for GMAIL_FETCH_EMAILS and execute
      // it in two hops. The preset is fixed at creation, so an old session is
      // replaced rather than reused.
      if (isDirectToolsSession(existing)) {
        // The allowlist is fixed at creation too, so a session made before the
        // user connected Notion will never expose Notion's tools. Widen it in
        // place rather than throwing the session (and its history) away.
        // `toolkits` is a union - only the allowlist variant has `enabled`.
        const configured = existing.config?.toolkits;
        const current = (
          configured && "enabled" in configured ? configured.enabled : []
        )
          .map((slug) => String(slug).toLowerCase())
          .sort();

        const missing = wanted.filter((slug) => !current.includes(slug));

        if (missing.length > 0) {
          console.info(
            `[composio] widening session ${sessionId} with: ${missing.join(", ")}`
          );
          await existing.update({ toolkits: wanted });

          const refreshed = await composio.sessions.use(sessionId);
          return {
            session: refreshed,
            sessionId: refreshed.sessionId,
            created: false,
          };
        }

        return { session: existing, sessionId: existing.sessionId, created: false };
      }

      console.info(
        `[composio] session ${sessionId} predates direct tools, replacing it`
      );
    } catch (error) {
      // Expired or deleted upstream - fall through and make a new one.
      console.warn(
        `[composio] could not reuse session ${sessionId}, creating a new one:`,
        error
      );
    }
  }

  const session = await composio.sessions.create(composioUserId(userEmail), {
    // Expose each toolkit's real tools (GMAIL_FETCH_EMAILS and friends)
    // instead of the search-then-execute router, which a small model
    // struggles to drive reliably.
    sessionPreset: SessionPreset.DIRECT_TOOLS,
    // Let Composio surface Connect Links when a toolkit is not authorised yet.
    manageConnections: true,
    toolkits: wanted,
  });

  await db
    .update(AgentConfig)
    .set({ composioSessionId: session.sessionId })
    .where(eq(AgentConfig.id, agentId));

  return { session, sessionId: session.sessionId, created: true };
}

/**
 * Executable tools for a session. Returns an empty list rather than throwing,
 * so a Composio outage degrades the agent to plain chat instead of a 500.
 */
export async function getSessionTools(
  session: ComposioSession
): Promise<ComposioTools> {
  try {
    return await session.tools();
  } catch (error) {
    console.error("[composio] failed to load tools:", error);
    return [] as unknown as ComposioTools;
  }
}

/**
 * Active connected accounts for a user, grouped by lowercased toolkit slug:
 * `{ gmail: ["ca_123"], slack: ["ca_456"] }`.
 *
 * Returns `{}` rather than throwing - a lookup failure should degrade the
 * agent to "nothing connected", not break the request.
 */
export async function getActiveConnectedAccounts(
  userEmail: string,
  toolSlugs: string[] = []
): Promise<Record<string, string[]>> {
  if (toolSlugs.length === 0) return {};

  try {
    const accounts = await getComposio().connectedAccounts.list({
      userIds: [composioUserId(userEmail)],
      toolkitSlugs: toolSlugs,
      statuses: ["ACTIVE"],
    });

    return (accounts.items ?? []).reduce<Record<string, string[]>>(
      (grouped, account) => {
        const slug = account?.toolkit?.slug?.toLowerCase();
        if (!slug) return grouped;

        grouped[slug] = [...(grouped[slug] ?? []), account.id];
        return grouped;
      },
      {}
    );
  } catch (error) {
    console.error("[composio] error fetching connected accounts:", error);
    return {};
  }
}

/**
 * Every toolkit this user has authorised, whatever the agent has selected.
 * Used when an agent has no explicit toolkit list, so it gets all of them.
 */
export async function listActiveToolkitSlugs(
  userEmail: string
): Promise<string[]> {
  try {
    const accounts = await getComposio().connectedAccounts.list({
      userIds: [composioUserId(userEmail)],
      statuses: ["ACTIVE"],
    });

    const slugs = new Set<string>();
    for (const account of accounts.items ?? []) {
      const slug = account?.toolkit?.slug?.toLowerCase();
      if (slug) slugs.add(slug);
    }

    return [...slugs];
  } catch (error) {
    console.error("[composio] error listing connected toolkits:", error);
    return [];
  }
}

export type ToolkitConnection = {
  slug: string;
  name: string;
  isConnected: boolean;
};

/**
 * The toolkits this user can actually use, for the Tools tab.
 * `isConnected: true` returns only authorised ones.
 */
export async function listToolkits(
  session: ComposioSession,
  options: { onlyConnected?: boolean } = {}
): Promise<ToolkitConnection[]> {
  const result = await session.toolkits(
    options.onlyConnected ? { isConnected: true } : undefined
  );

  const items = (result as { items?: unknown[] })?.items ?? [];

  return items.map((item) => {
    const toolkit = item as {
      slug?: string;
      name?: string;
      isConnected?: boolean;
      connected?: boolean;
    };

    return {
      slug: toolkit.slug ?? "",
      name: toolkit.name ?? toolkit.slug ?? "",
      isConnected: Boolean(toolkit.isConnected ?? toolkit.connected),
    };
  });
}

/**
 * Starts an OAuth connection for a toolkit and returns the link the user has
 * to open. Used by the Tools tab's Connect button.
 */
export async function authorizeToolkit(
  session: ComposioSession,
  toolkit: string,
  callbackUrl?: string
) {
  const request = await session.authorize(
    toolkit,
    callbackUrl ? { callbackUrl } : undefined
  );

  return {
    redirectUrl: request.redirectUrl ?? null,
    connectionId: request.id ?? null,
  };
}

/** The user has authorized nothing yet, so there is no session to build. */
export class NoConnectedToolkitsError extends Error {
  constructor() {
    super("No connected toolkits for this user.");
    this.name = "NoConnectedToolkitsError";
  }
}

/**
 * Disconnect a toolkit for one user.
 *
 * Deletes every connected account for that toolkit (`connectedAccounts.delete`),
 * which is what makes the toolkit show as unconnected again. `disable()` would
 * only pause it, and `revoke()` is for killing the upstream token without
 * removing the record.
 *
 * Returns how many accounts were removed.
 */
export async function disconnectToolkit(
  userEmail: string,
  toolkit: string
): Promise<number> {
  const composio = getComposio();

  const accounts = await composio.connectedAccounts.list({
    userIds: [composioUserId(userEmail)],
    toolkitSlugs: [toolkit],
    limit: 50,
  });

  let removed = 0;

  for (const account of accounts.items ?? []) {
    try {
      await composio.connectedAccounts.delete(account.id);
      removed += 1;
    } catch (error) {
      console.error(
        `[composio] could not delete connected account ${account.id}:`,
        error
      );
    }
  }

  return removed;
}

/**
 * Drops a Composio session. Sessions pin their toolkit allowlist at creation,
 * so after disconnecting something the stored session has to go - the next
 * message builds a fresh one from what is actually connected.
 */
export async function deleteSession(sessionId: string): Promise<void> {
  try {
    await getComposio().sessions.delete(sessionId);
  } catch (error) {
    // Already gone upstream is fine - the stored id is cleared either way.
    console.warn(`[composio] could not delete session ${sessionId}:`, error);
  }
}

/** A Composio API key is missing a write scope. */
export class ComposioPermissionError extends Error {
  constructor(public readonly detail: string) {
    super(detail);
    this.name = "ComposioPermissionError";
  }
}

export type AuthorizeResult = {
  redirectUrl: string | null;
  connectionId: string | null;
  /** Already connected - no redirect needed. */
  alreadyConnected: boolean;
};

/**
 * The project's auth config for a toolkit, created with Composio-managed
 * OAuth if it does not exist yet. Swap `use_composio_managed_auth` for
 * `use_custom_auth` + credentials to ship your own OAuth app.
 */
async function getOrCreateAuthConfig(toolkit: string): Promise<string> {
  const composio = getComposio();

  const existing = await composio.authConfigs.list({ limit: 100 });
  const match = (existing?.items ?? []).find(
    (config) => config.toolkit?.slug?.toLowerCase() === toolkit
  );

  if (match?.id) {
    // Without this flag a session reports the toolkit as
    // `connection: { isActive: false, authConfig: null }` and every tool call
    // fails with "No active connection found for toolkit(s)" - even when the
    // user has a perfectly healthy ACTIVE connected account.
    if (!match.isEnabledForToolRouter) {
      await enableForToolRouter(match.id, toolkit);
    }

    return match.id;
  }

  const created = await composio.authConfigs.create(toolkit, {
    type: "use_composio_managed_auth",
    name: `${toolkit} (Orbit)`,
    isEnabledForToolRouter: true,
  });

  return created.id;
}

/** Repairs an auth config made before the tool-router flag was set. */
async function enableForToolRouter(authConfigId: string, toolkit: string) {
  try {
    // `update` uses a different discriminator from `create`: "default" means
    // Composio-managed auth, "custom" means your own OAuth credentials.
    await getComposio().authConfigs.update(authConfigId, {
      type: "default",
      isEnabledForToolRouter: true,
    });

    console.info(`[composio] enabled ${toolkit} auth config for the tool router`);
  } catch (error) {
    console.error(
      `[composio] could not enable ${toolkit} for the tool router:`,
      error
    );
  }
}

/**
 * Starts the OAuth flow for one toolkit without needing a session.
 *
 * Uses `connectedAccounts.link()`. `toolkits.authorize()` looks like the
 * obvious call, but it routes through the retired initiate endpoint and
 * Composio now rejects it for managed OAuth auth configs:
 * "Creating connections on this endpoint ... is no longer supported."
 */
export async function connectToolkit(
  userEmail: string,
  toolkit: string,
  callbackUrl?: string
): Promise<AuthorizeResult> {
  const composio = getComposio();
  const userId = composioUserId(userEmail);

  try {
    const authConfigId = await getOrCreateAuthConfig(toolkit);

    const request = await composio.connectedAccounts.link(
      userId,
      authConfigId,
      callbackUrl ? { callbackUrl } : undefined
    );
    const state = request.toJSON();

    return {
      redirectUrl: state.redirectUrl ?? null,
      connectionId: state.id ?? null,
      alreadyConnected: state.status === "ACTIVE",
    };
  } catch (error) {
    const status = (error as { status?: number })?.status;
    const detail =
      (error as { details?: { message?: string } })?.details?.message ??
      (error instanceof Error ? error.message : String(error));

    if (status === 403) {
      throw new ComposioPermissionError(detail);
    }

    throw error;
  }
}
