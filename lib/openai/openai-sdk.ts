import "server-only";

import OpenAI from "openai";

import {
  buildAgentInstructions,
  type InstructionContext,
} from "@/lib/openai/agent-instructions";
import {
  Agent,
  OpenAIProvider,
  Runner,
  type AgentInputItem,
  type Tool,
} from "@openai/agents";
import { modelFor, resolveProvider, type ModelTask } from "@/lib/openai/models";

/**
 * The provider is chosen by which key is configured - see lib/openai/models.ts.
 * Both speak the OpenAI Chat Completions API, so the Agents SDK drives either
 * one through OpenAIProvider.
 */
export { DEEPSEEK_BASE_URL, DEEPSEEK_TOOL_CALLING_MODEL } from "@/lib/openai/models";

/** Thrown when the server has no model credentials at all. */
export class MissingApiKeyError extends Error {
  constructor() {
    super("No model API key is set. Add OPENAI_API_KEY or DEEPSEEK_API_KEY.");
    this.name = "MissingApiKeyError";
  }
}

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
};

/** Tools an agent can call - Composio returns these in Agents SDK shape. */
export type AgentTools = Tool[];

export type RunAgentOptions = {
  /** Agent name, as configured by the user. */
  name: string;
  /** What the agent is for - becomes part of its system instructions. */
  description: string;
  /**
   * Tools this agent may call. Empty for now; pass `tool({...})` definitions
   * from the Agents SDK once they exist.
   */
  tools?: Tool[];
  /** Catalog, connections, timezone and carried-over workflow state. */
  context?: Omit<InstructionContext, "agentName" | "customInstructions">;
  /** The message the user just sent. */
  message: string;
  /** Earlier turns, oldest first, for conversational context. */
  history?: ChatTurn[];
  /** Which model tier this run should use. */
  task?: ModelTask;
  /** Overrides the model entirely, ignoring `task`. */
  model?: string;
  /**
   * Caps tool-calling loops so one request cannot run away. Each turn is a
   * full model round trip carrying every tool schema, so this bounds latency
   * as much as cost.
   */
  maxTurns?: number;
};

export type RunAgentResult = {
  output: string;
  model: string;
  /** Tools the model actually called, in the order first used. */
  toolCalls: string[];
};

/**
 * Pulls tool names out of a finished run.
 *
 * Deliberately defensive: this reads the SDK's internal item shape, and an
 * execution log is not worth failing a routine over if that shape changes.
 */
function extractToolCalls(result: unknown): string[] {
  const items = (result as { newItems?: unknown[] })?.newItems;
  if (!Array.isArray(items)) return [];

  const names: string[] = [];

  for (const item of items) {
    const record = item as { type?: string; rawItem?: { name?: string } };
    const name = record?.rawItem?.name;

    if (record?.type === "tool_call_item" && typeof name === "string") {
      names.push(name);
    }
  }

  return [...new Set(names)];
}

/**
 * The Agents SDK serialises a previous assistant turn as
 * `content: [{ type: "text", text: "..." }]`. DeepSeek documents assistant
 * `content` as a plain string, so flatten it on the way out; every other
 * message is passed through untouched.
 */
function flattenAssistantContent(body: string) {
  try {
    const payload = JSON.parse(body);
    if (!Array.isArray(payload?.messages)) return body;

    let changed = false;

    payload.messages = payload.messages.map(
      (message: { role?: string; content?: unknown }) => {
        if (message?.role !== "assistant" || !Array.isArray(message.content)) {
          return message;
        }

        changed = true;
        const text = message.content
          .map((part: { text?: string }) =>
            typeof part?.text === "string" ? part.text : "",
          )
          .join("");

        return { ...message, content: text };
      },
    );

    return changed ? JSON.stringify(payload) : body;
  } catch {
    // Not JSON we understand - send it as-is.
    return body;
  }
}

/**
 * One Runner per process, reused across requests. It holds the model provider
 * (an HTTP client), so rebuilding it per request would waste connections.
 */
let runner: Runner | null = null;
let runnerProvider: string | null = null;

function getRunner() {
  const provider = resolveProvider();

  // Rebuilt if the configured provider changes, so adding a key does not
  // require a restart to take effect.
  if (runner && runnerProvider === provider.name) return runner;

  if (!provider.apiKey) {
    throw new MissingApiKeyError();
  }

  const client = new OpenAI({
    apiKey: provider.apiKey,
    baseURL: provider.baseURL,
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === "string") {
        return fetch(input, {
          ...init,
          body: flattenAssistantContent(init.body),
        });
      }

      return fetch(input, init);
    },
  });

  const modelProvider = new OpenAIProvider({
    // DeepSeek implements Chat Completions, not the OpenAI Responses API.
    useResponses: false,
    openAIClient: client,
  });

  runner = new Runner({
    modelProvider,
    // Tracing uploads to OpenAI; keep runs local either way.
    tracingDisabled: true,
  });

  runnerProvider = provider.name;
  return runner;
}

/**
 * Creates an agent from a stored configuration and runs one turn against it.
 *
 * Everything that varies per agent - name, purpose, tools - is a parameter, so
 * a caller only needs the row from `agent_config` plus the new message.
 */
export async function runAgent({
  name,
  description,
  tools = [],
  context = {},
  message,
  history = [],
  task = "default",
  model,
  maxTurns = 6,
}: RunAgentOptions): Promise<RunAgentResult> {
  // A VM run is a long loop of small mechanical decisions, so it uses the
  // cheaper model; everything else uses the better one.
  const chosenModel = model ?? modelFor(task);
  const agent = new Agent({
    name,
    instructions: buildAgentInstructions({
      agentName: name,
      customInstructions: description,
      ...context,
    }),
    model: chosenModel,
    tools,
    // No `outputType`: it makes the SDK send response_format json_schema,
    // which DeepSeek rejects with 400 "This response_format type is
    // unavailable now". The prompt asks for JSON and parseAgentResponse
    // validates it instead.
  });

  const input: AgentInputItem[] = [
    ...history.map(
      (turn): AgentInputItem =>
        turn.role === "user"
          ? { role: "user", content: turn.content }
          : {
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: turn.content }],
            },
    ),
    { role: "user", content: message },
  ];

  const result = await getRunner().run(agent, input, { maxTurns });

  return {
    output:
      typeof result.finalOutput === "string"
        ? result.finalOutput
        : JSON.stringify(result.finalOutput ?? ""),
    model: chosenModel,
    toolCalls: extractToolCalls(result),
  };
}
