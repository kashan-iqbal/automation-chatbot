import "server-only";

import { eq } from "drizzle-orm";

import { AgentConfig, db } from "@/db";

/**
 * Keeps `agent_config.tools` in step with what the user has connected.
 *
 * The column is a *mirror* of the connected set, never the authority on it.
 * Composio's ACTIVE connected accounts are the only source of truth: an app
 * the user authorized must never look disconnected to the agent just because
 * this column missed an update. Treating it as the authority is what made the
 * agent insist Notion was not connected while the Tools tab showed it was.
 *
 * It still earns its place - every toolkit it lists adds ~60 tool schemas to
 * every model round trip (~127 KB each), so the stored list is what scopes
 * the Composio session.
 */

const normalise = (slugs: unknown): string[] =>
  Array.isArray(slugs)
    ? [...new Set(slugs.filter((s): s is string => typeof s === "string").map((s) => s.toLowerCase()))].sort()
    : [];

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * Rewrites every agent's toolkit list to exactly what is connected now.
 *
 * Self-healing in both directions: a toolkit authorized outside the app (or
 * one whose confirmation poll was abandoned) is added, and a revoked one is
 * dropped. Any agent that loses a toolkit also loses its stored Composio
 * session, because a session's allowlist is frozen at creation and would keep
 * handing the agent tools it can no longer authenticate.
 *
 * Returns the session ids that were cleared, for the caller to delete upstream.
 */
export async function syncToolkits(
  userEmail: string,
  connectedSlugs: string[]
): Promise<string[]> {
  const connected = normalise(connectedSlugs);

  const agents = await db
    .select({
      id: AgentConfig.id,
      tools: AgentConfig.tools,
      composioSessionId: AgentConfig.composioSessionId,
    })
    .from(AgentConfig)
    .where(eq(AgentConfig.userEmail, userEmail));

  const staleSessions: string[] = [];

  for (const agent of agents) {
    const current = normalise(agent.tools);
    if (sameSet(current, connected)) continue;

    // Only a removal invalidates the session. A session that is missing a
    // newly connected toolkit is widened in place when it is next used.
    const lostOne = current.some((slug) => !connected.includes(slug));

    if (lostOne && agent.composioSessionId) {
      staleSessions.push(agent.composioSessionId);
    }

    await db
      .update(AgentConfig)
      .set({
        tools: connected,
        ...(lostOne ? { composioSessionId: null } : {}),
      })
      .where(eq(AgentConfig.id, agent.id));
  }

  return staleSessions;
}

/**
 * Removes a toolkit from every agent the user owns, and clears any stored
 * Composio session that still lists it - a session's allowlist is fixed at
 * creation, so a stale one would keep handing the agent tools it can no
 * longer authenticate.
 *
 * Returns the session ids that were cleared, for the caller to delete upstream.
 */
export async function removeToolkitFromAgents(
  userEmail: string,
  toolkit: string
): Promise<string[]> {
  const slug = toolkit.toLowerCase();

  const agents = await db
    .select({
      id: AgentConfig.id,
      tools: AgentConfig.tools,
      composioSessionId: AgentConfig.composioSessionId,
    })
    .from(AgentConfig)
    .where(eq(AgentConfig.userEmail, userEmail));

  const staleSessions: string[] = [];

  for (const agent of agents) {
    const current = normalise(agent.tools);
    const next = current.filter((item) => item !== slug);
    const hadIt = next.length !== current.length;

    // Every agent's session is rebuilt, not just the ones that listed the
    // toolkit explicitly: an agent with an empty allowlist gets *all*
    // connected toolkits, so its session may hold this one too.
    if (agent.composioSessionId) {
      staleSessions.push(agent.composioSessionId);
    }

    if (hadIt || agent.composioSessionId) {
      await db
        .update(AgentConfig)
        .set({
          ...(hadIt ? { tools: next } : {}),
          composioSessionId: null,
        })
        .where(eq(AgentConfig.id, agent.id));
    }
  }

  return staleSessions;
}
