import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { and, asc, eq, gte } from "drizzle-orm";

import {
  AgentConfig,
  CHAT_RETENTION_DAYS,
  ChatMessages,
  Routines,
  Tools,
  db,
} from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import { syncToolkits } from "@/lib/agent-tools";
import {
  MissingApiKeyError,
  runAgent,
  type AgentTools,
  type ChatTurn,
} from "@/lib/openai/openai-sdk";
import type {
  SavedRoutineEntry,
  ToolCatalogEntry,
} from "@/lib/openai/agent-instructions";
import { triggerRoutineNow } from "@/lib/routine-trigger";
import {
  parseAgentResponse,
  type AgentResponse,
} from "@/lib/openai/agent-responce-schema";
import { toDisplayText } from "@/lib/agent-reply";
import { createVmTools, newVmToolState } from "@/lib/openai/vm-tools";
import {
  NoConnectedToolkitsError,
  getOrCreateAgentSession,
  getSessionTools,
  isComposioConfigured,
  listActiveToolkitSlugs,
} from "@/lib/composio/composio";

export const dynamic = "force-dynamic";
/**
 * A tool-calling turn is several model round trips, each carrying every tool
 * schema (~127 KB for one toolkit, ~425 KB for two). 60s was not enough.
 * Keep this >= the client timeout in ChatProvider.
 */
export const maxDuration = 120;

const MAX_MESSAGE_LENGTH = 4000;

/** The oldest turn still in retention. */
const retentionFloor = () =>
  new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
/** How many earlier turns are replayed to the model for context. */
const HISTORY_LIMIT = 20;

type ChatRequestBody = {
  agentId?: unknown;
  agentName?: unknown;
  message?: unknown;
  timezone?: unknown;
};

/** Today in the user's timezone, so "tomorrow" resolves the way they expect. */
function todayIn(timezone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** Rejects a client-supplied timezone that Intl does not recognise. */
function safeTimezone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "UTC";

  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}

/**
 * Send one message to an agent.
 *
 * Body: { agentId: uuid, agentName?: string, message: string, timezone?: string }
 *
 * `agentName` is accepted because the client sends it, but it is never used to
 * build the prompt - the agent's name, description and ownership are read from
 * the database, so a caller cannot reshape someone else's agent by lying about
 * them.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { agentId, message, timezone } = (body ?? {}) as ChatRequestBody;

  if (typeof agentId !== "string" || !isUuid(agentId)) {
    return NextResponse.json(
      { message: "A valid agentId is required.", field: "agentId" },
      { status: 400 }
    );
  }

  const trimmedMessage = typeof message === "string" ? message.trim() : "";

  if (!trimmedMessage) {
    return NextResponse.json(
      { message: "Message is required.", field: "message" },
      { status: 400 }
    );
  }

  if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      {
        message: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
        field: "message",
      },
      { status: 400 }
    );
  }

  const userTimezone = safeTimezone(timezone);

  try {
    // Ownership check and config load in one query: another user's agent id
    // matches no row, so it is indistinguishable from one that never existed.
    const [agent] = await db
      .select({
        id: AgentConfig.id,
        name: AgentConfig.name,
        description: AgentConfig.description,
        composioSessionId: AgentConfig.composioSessionId,
        toolkits: AgentConfig.tools,
      })
      .from(AgentConfig)
      .where(and(eq(AgentConfig.id, agentId), eq(AgentConfig.userEmail, email)))
      .limit(1);

    if (!agent) {
      return NextResponse.json(
        { message: "Agent not found." },
        { status: 404 }
      );
    }

    // Earlier turns, oldest first, so the model sees the conversation in order.
    const previous = await db
      .select({
        role: ChatMessages.role,
        content: ChatMessages.content,
        response: ChatMessages.response,
      })
      .from(ChatMessages)
      .where(
        and(
          eq(ChatMessages.agentId, agent.id),
          eq(ChatMessages.userEmail, email),
          // Expired turns are never replayed to the model, whether or not the
          // retention sweep has reached them yet.
          gte(ChatMessages.createdAt, retentionFloor())
        )
      )
      .orderBy(asc(ChatMessages.createdAt))
      .limit(HISTORY_LIMIT);

    // Carry the workflow forward so nothing already collected is asked again.
    const lastState = [...previous]
      .reverse()
      .find((turn) => turn.response?.state)?.response?.state;

    // The product's tool catalog. The agent may only suggest these slugs.
    const catalog = await db
      .select({
        slug: Tools.slug,
        name: Tools.name,
        description: Tools.description,
      })
      .from(Tools)
      .where(eq(Tools.isActive, true));

    const availableTools: ToolCatalogEntry[] = catalog;

    // The routines this agent owns, so "run my digest now" can be matched to
    // a real id instead of being guessed at.
    const savedRoutines: SavedRoutineEntry[] = await db
      .select({
        id: Routines.id,
        name: Routines.name,
        goal: Routines.goal,
        isActive: Routines.isActive,
      })
      .from(Routines)
      .where(
        and(eq(Routines.agentId, agent.id), eq(Routines.userEmail, email))
      );

    // Composio session: reused when the agent already has one, created and
    // stored otherwise. A Composio failure must not block plain chat, so the
    // agent falls back to running with no tools.
    let tools: AgentTools = [];
    let connectedTools: string[] = [];

    if (isComposioConfigured()) {
      try {
        // Composio's ACTIVE connected accounts are the only authority on
        // what is connected. `agent_config.tools` mirrors that set and is
        // synced below: deriving "connected" from the column instead is what
        // let one missed write convince the agent that an app the user had
        // authorized was unavailable.
        const activeSlugs = await listActiveToolkitSlugs(email);
        connectedTools = activeSlugs;

        const stored = (agent.toolkits ?? [])
          .map((slug) => slug.toLowerCase())
          .sort();

        let sessionId = agent.composioSessionId;

        if (stored.join(",") !== [...activeSlugs].sort().join(",")) {
          console.warn(
            `[api/agent/chat] toolkit drift for agent ${agent.id}: stored [${stored}] vs connected [${activeSlugs}] - syncing`
          );

          // Returns the sessions it invalidated; this agent's may be one.
          const cleared = await syncToolkits(email, activeSlugs);
          if (sessionId && cleared.includes(sessionId)) sessionId = null;
        }

        // With nothing authorized there is no session to build; the agent
        // simply runs without tools and asks the user to connect one.
        if (connectedTools.length > 0) {
          const { session: composioSession } = await getOrCreateAgentSession({
            agentId: agent.id,
            userEmail: email,
            sessionId,
            toolkits: connectedTools,
          });

          tools = await getSessionTools(composioSession);

          // Every schema is re-sent on each model round trip, so a wide
          // allowlist is the main driver of latency. Scope an agent with
          // AgentConfig.tools to cut this down.
          if (tools.length > 80) {
            console.warn(
              `[api/agent/chat] ${tools.length} tools in context for agent ${agent.id} - expect slow turns`
            );
          }
        }
      } catch (error) {
        if (error instanceof NoConnectedToolkitsError) {
          // Expected whenever the user has not connected anything yet.
          tools = [];
        } else {
          console.error("[api/agent/chat] Composio unavailable:", error);
          // The prompt must not claim an app is usable when the tools that
          // back it failed to load, or the agent says "connected" and then
          // cannot act on it.
          connectedTools = [];
        }
      }
    }

    // Built after the Composio lookup so stale turns can be rewritten.
    const connectedSet = new Set(connectedTools);

    const history: ChatTurn[] = previous.map((turn) => {
      if (turn.role !== "assistant") {
        return { role: "user" as const, content: turn.content };
      }

      // Replay the assistant's own JSON envelope rather than just its prose:
      // seeing plain text in its history is what made the model drift back to
      // type "message" and drop the connection cards. `state` is left out -
      // the latest one is passed separately as previousState.
      const { response } = turn;

      if (!response) {
        return { role: "assistant" as const, content: turn.content };
      }

      // A past "connect this first" turn whose tools are now connected is
      // stale. Left in place the model keeps repeating the demand even though
      // the connected list says otherwise, so it is downgraded to a plain
      // message with no pending tools.
      const isStaleConnectionDemand =
        response.type === "connection_required" &&
        response.suggestedTools.length > 0 &&
        response.suggestedTools.every((tool) => connectedSet.has(tool.slug));

      const content = JSON.stringify(
        isStaleConnectionDemand
          ? {
              type: "message",
              message: response.message,
              suggestedTools: [],
              selection: null,
              question: null,
              routine: null,
            }
          : {
              type: response.type,
              message: response.message,
              suggestedTools: response.suggestedTools,
              selection: response.selection,
              question: response.question,
              routine: response.routine,
            }
      );

      return { role: "assistant" as const, content };
    });

    // Run before writing: a model failure should not leave an orphan user
    // message with no reply sitting in the history.
    const startedAt = Date.now();

    /**
     * The VM desktop, offered as tools alongside the connected apps.
     *
     * Attached to every turn rather than only when needed, because the model
     * is the one that decides whether the connected apps are enough - it
     * cannot make that call if the fallback is not on the table. Connecting
     * to the sandbox is lazy, so a conversation that never browses never
     * starts a VM.
     */
    const vmState = newVmToolState();
    const vmTools = createVmTools({
      agentId: agent.id,
      userEmail: email,
      state: vmState,
    });

    const { output, model, toolCalls } = await runAgent({
      name: agent.name,
      description: agent.description,
      tools: [...tools, ...vmTools],
      context: {
        availableTools,
        connectedTools,
        timezone: userTimezone,
        today: todayIn(userTimezone),
        savedRoutines,
        vmEnabled: vmTools.length > 0,
        previousState: lastState ? JSON.stringify(lastState) : undefined,
      },
      message: trimmedMessage,
      history,
      // Browsing is a long loop of small decisions; the cheaper tier handles
      // it, and a turn that never touches the VM is unaffected.
      task: "default",
      // A browse-read-answer loop needs more hops than a plain reply.
      maxTurns: vmTools.length > 0 ? 10 : 6,
    });

    const latencyMs = Date.now() - startedAt;

    const agentResponse: AgentResponse = parseAgentResponse(output);

    /**
     * A request to run a routine is acted on here, not just rendered.
     *
     * It goes through the same `triggerRoutineNow` the Run button uses, so
     * there is one execution path: the run is queued and handed to the same
     * Inngest function the scheduler feeds. The message is then replaced with
     * what actually happened - the model cannot be allowed to narrate the
     * outcome of something it has not seen.
     */
    if (agentResponse.type === "routine_run_requested") {
      const requestedId = agentResponse.runRoutine?.routineId ?? "";

      // Only an id this agent really owns. A hallucinated id runs nothing.
      const target = savedRoutines.find(
        (routine) => routine.id === requestedId
      );

      if (!target) {
        agentResponse.type = "message";
        agentResponse.runRoutine = null;
        agentResponse.message =
          savedRoutines.length > 0
            ? "I could not tell which routine you meant. Which one should I run?"
            : "You have no saved routines yet. Describe what you would like to automate and I will set one up.";
      } else {
        const result = await triggerRoutineNow({
          routineId: target.id,
          userEmail: email,
        });

        agentResponse.type = "message";
        agentResponse.runRoutine = null;
        agentResponse.message = result.ok
          ? `Started "${target.name}" now. It is running in the background - the result will appear in Routine Execution History.`
          : result.message;
      }
    }

    // The parser already refuses to hand back an envelope as the message;
    // this covers the remaining path, where it returned an empty one and the
    // raw output would have been stored as the reply.
    const reply =
      agentResponse.message.trim() || toDisplayText(output.trim());

    // Both turns land together, or neither does.
    const stored = await db.transaction(async (tx) =>
      tx
        .insert(ChatMessages)
        .values([
          {
            agentId: agent.id,
            userEmail: email,
            role: "user",
            content: trimmedMessage,
          },
          {
            agentId: agent.id,
            userEmail: email,
            role: "assistant",
            content: reply,
            response: { ...agentResponse, message: reply },
            // Kept with the turn so the conversation can be read back later
            // without guessing which model answered or what it could reach.
            model,
            toolCalls,
            connectedTools,
            latencyMs,
          },
        ])
        .returning({
          id: ChatMessages.id,
          role: ChatMessages.role,
          content: ChatMessages.content,
          response: ChatMessages.response,
          createdAt: ChatMessages.createdAt,
        })
    );

    return NextResponse.json(
      {
        reply,
        model,
        response: { ...agentResponse, message: reply },
        // Connection status comes from the backend; the UI never asks the user.
        connectedTools,
        messages: stored,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof MissingApiKeyError) {
      console.error("[api/agent/chat] DEEPSEEK_API_KEY is not configured.");
      return NextResponse.json(
        { message: "The chat service is not configured." },
        { status: 503 }
      );
    }

    console.error("[api/agent/chat] failed to generate a reply:", error);

    return NextResponse.json(
      {
        message: "Could not get a reply from the agent. Please try again.",
        error:
          process.env.NODE_ENV === "production"
            ? undefined
            : error instanceof Error
              ? error.message
              : String(error),
      },
      { status: 500 }
    );
  }
}
