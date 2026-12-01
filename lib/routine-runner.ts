import "server-only";

import { and, eq } from "drizzle-orm";

import {
  AgentConfig,
  RoutineRuns,
  Routines,
  Tools,
  db,
  type RoutineRunLog,
} from "@/db";
import {
  NoConnectedToolkitsError,
  getOrCreateAgentSession,
  getSessionTools,
  isComposioConfigured,
  listActiveToolkitSlugs,
} from "@/lib/composio/composio";
import type { ToolCatalogEntry } from "@/lib/openai/agent-instructions";
import {
  parseAgentResponse,
  type AgentResponse,
} from "@/lib/openai/agent-responce-schema";
import { runAgent, type AgentTools } from "@/lib/openai/openai-sdk";
import { createVmTools, newVmToolState } from "@/lib/openai/vm-tools";
import { safeTimeZone } from "@/lib/routine-schedule";

/**
 * Running one routine, end to end.
 *
 * Kept out of the Inngest function so the orchestration - steps, retries and
 * status - stays readable, and so this can be exercised on its own.
 */

/** A routine cannot run without the apps it was built around. */
export class ToolkitNotConnectedError extends Error {
  constructor(readonly missing: string[]) {
    super(
      `Not connected: ${missing.join(", ")}. Reconnect ${
        missing.length === 1 ? "it" : "them"
      } and the next run will go through.`
    );
    this.name = "ToolkitNotConnectedError";
  }
}

export type RoutineRunContext = NonNullable<
  Awaited<ReturnType<typeof loadRunContext>>
>;

export type RoutineExecution = {
  output: string;
  response: AgentResponse;
  toolCalls: string[];
  logs: RoutineRunLog[];
};

const log = (step: string, detail?: string): RoutineRunLog => ({
  at: new Date().toISOString(),
  step,
  ...(detail ? { detail } : {}),
});

/**
 * Everything one run needs, in a single query.
 *
 * Returns null when the run, its routine or its agent was deleted after the
 * job was queued - a deleted routine must not resurrect itself.
 */
export async function loadRunContext(runId: string) {
  const [row] = await db
    .select({
      runId: RoutineRuns.id,
      runStatus: RoutineRuns.status,
      attempt: RoutineRuns.attempt,
      scheduledFor: RoutineRuns.scheduledFor,
      trigger: RoutineRuns.trigger,
      userEmail: RoutineRuns.userEmail,

      routineId: Routines.id,
      routineName: Routines.name,
      goal: Routines.goal,
      instructions: Routines.instructions,
      schedule: Routines.schedule,
      routineTools: Routines.tools,
      isActive: Routines.isActive,

      agentId: AgentConfig.id,
      agentName: AgentConfig.name,
      agentDescription: AgentConfig.description,
      agentTools: AgentConfig.tools,
      composioSessionId: AgentConfig.composioSessionId,
    })
    .from(RoutineRuns)
    .innerJoin(Routines, eq(RoutineRuns.routineId, Routines.id))
    .innerJoin(AgentConfig, eq(RoutineRuns.agentId, AgentConfig.id))
    .where(eq(RoutineRuns.id, runId))
    .limit(1);

  if (!row) return null;

  // Crossing an Inngest step boundary turns this value into JSON, so it is
  // handed over as a string rather than a Date that would silently change
  // type on the way back.
  return { ...row, scheduledFor: row.scheduledFor.toISOString() };
}

/**
 * Runs the routine's instructions through its agent with the tools it needs.
 *
 * Throws on anything that should mark the run failed; the caller owns status
 * and retries.
 */
export async function executeRoutine(
  context: RoutineRunContext
): Promise<RoutineExecution> {
  const logs: RoutineRunLog[] = [];

  if (!isComposioConfigured()) {
    throw new Error("Composio is not configured, so no tools can be loaded.");
  }

  const connected = await listActiveToolkitSlugs(context.userEmail);
  logs.push(log("connections", `connected: ${connected.join(", ") || "none"}`));

  const required = (context.routineTools ?? []).map((tool) =>
    tool.slug.toLowerCase()
  );

  // Fail loudly rather than let the agent run without the app it needs and
  // then report a confident summary of work it never did.
  const missing = required.filter((slug) => !connected.includes(slug));
  if (missing.length > 0) throw new ToolkitNotConnectedError(missing);

  // The routine's own tools when it named any, otherwise whatever the agent
  // is scoped to. Each toolkit adds ~60 schemas to every model round trip.
  const scoped =
    required.length > 0
      ? required
      : (context.agentTools ?? [])
          .map((slug) => slug.toLowerCase())
          .filter((slug) => connected.includes(slug));

  const toolkits = scoped.length > 0 ? scoped : connected;

  let tools: AgentTools = [];

  if (toolkits.length > 0) {
    try {
      const { session } = await getOrCreateAgentSession({
        agentId: context.agentId,
        userEmail: context.userEmail,
        sessionId: context.composioSessionId,
        toolkits,
      });

      tools = await getSessionTools(session);
      logs.push(
        log("tools", `${tools.length} tools from ${toolkits.join(", ")}`)
      );
    } catch (error) {
      if (!(error instanceof NoConnectedToolkitsError)) throw error;
      logs.push(log("tools", "nothing connected"));
    }
  }

  const catalog = await db
    .select({
      slug: Tools.slug,
      name: Tools.name,
      description: Tools.description,
    })
    .from(Tools)
    .where(eq(Tools.isActive, true));

  const timezone = safeTimeZone(context.schedule?.timezone);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  logs.push(log("agent", `running "${context.routineName}"`));

  /**
   * The same VM desktop the chat can use.
   *
   * A scheduled routine gets the browser too, so "every morning, summarise
   * the news" works without an integration for the news site. Connecting is
   * lazy, so a routine that only uses Gmail never starts a VM.
   */
  const vmState = newVmToolState();
  const vmTools = createVmTools({
    agentId: context.agentId,
    userEmail: context.userEmail,
    state: vmState,
  });

  if (vmTools.length > 0) {
    logs.push(log("vm", "desktop tools available to this run"));
  }

  const result = await runAgent({
    name: context.agentName,
    description: context.agentDescription,
    tools: [...tools, ...vmTools],
    context: {
      availableTools: catalog as ToolCatalogEntry[],
      connectedTools: connected,
      timezone,
      today,
      vmEnabled: vmTools.length > 0,
      // Nobody is present to answer a question, so the agent must act.
      automated: true,
    },
    // The routine's generated instructions are the task for this run.
    message: context.instructions,
    /**
     * A routine with no connected toolkits has only the browser to work
     * with, so it is VM work by definition and uses the cheaper tier. One
     * that drives connected apps keeps the better model for deciding what to
     * do with them.
     */
    task: toolkits.length === 0 ? "vm" : "default",
    // A routine is usually read, then act, then report - more hops than one
    // chat turn needs, and browsing adds several more.
    maxTurns: vmTools.length > 0 ? 14 : 10,
  });

  if (vmState.visited.length > 0) {
    logs.push(log("vm", `pages read: ${vmState.visited.join(", ")}`));
  }

  if (vmState.loginRequiredFor) {
    logs.push(
      log("vm", `blocked by a sign-in at ${vmState.loginRequiredFor}`)
    );
  }

  const response = parseAgentResponse(result.output ?? "");

  logs.push(
    log(
      "result",
      `${response.type}; tools used: ${result.toolCalls.join(", ") || "none"}`
    )
  );

  return {
    output: response.message || result.output || "",
    response,
    toolCalls: result.toolCalls,
    logs,
  };
}

/**
 * Moves a queued run to "running", and reports whether this caller is the one
 * that moved it.
 *
 * The WHERE clause carries the old status, so the update is atomic: a second
 * delivery of the same event changes no rows and is told to stand down.
 */
export async function claimRun(runId: string): Promise<boolean> {
  const claimed = await db
    .update(RoutineRuns)
    .set({ status: "running", startedAt: new Date() })
    .where(and(eq(RoutineRuns.id, runId), eq(RoutineRuns.status, "queued")))
    .returning({ id: RoutineRuns.id });

  return claimed.length > 0;
}

/** Records an attempt, so a retried run shows how many times it has tried. */
export async function recordAttempt(runId: string, attempt: number) {
  await db
    .update(RoutineRuns)
    .set({ attempt })
    .where(eq(RoutineRuns.id, runId));
}

/** Marks a run finished, and denormalises the outcome onto its routine. */
export async function finishRun({
  runId,
  routineId,
  status,
  execution,
  error,
  nextRunAt,
}: {
  runId: string;
  routineId: string;
  status: "completed" | "failed";
  execution?: RoutineExecution;
  error?: string;
  nextRunAt?: Date | null;
}) {
  const finishedAt = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(RoutineRuns)
      .set({
        status,
        finishedAt,
        ...(execution
          ? {
              output: execution.output,
              response: execution.response,
              toolCalls: execution.toolCalls,
              logs: execution.logs,
            }
          : {}),
        ...(error ? { error } : {}),
      })
      .where(eq(RoutineRuns.id, runId));

    await tx
      .update(Routines)
      .set({
        lastRunAt: finishedAt,
        lastRunStatus: status,
        ...(nextRunAt !== undefined ? { nextRunAt } : {}),
      })
      .where(eq(Routines.id, routineId));
  });
}
