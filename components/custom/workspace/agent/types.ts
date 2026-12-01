import type { AgentResponse } from "@/lib/openai/agent-responce-schema";

/** The agent fields the AgentSpace UI needs, safe to pass to client components. */
export type AgentSummary = {
  id: string;
  name: string;
  description: string;
  agentImage: string;
  createdAt: string;
};

/**
 * "sending" and "failed" only ever apply to an optimistic user message that
 * has not been confirmed by the server.
 */
export type ChatMessageStatus = "sent" | "sending" | "failed";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  status: ChatMessageStatus;
  /** The structured turn, when the assistant produced one. */
  response?: AgentResponse | null;
  /** Toolkit slugs connected at the time of this turn, from the backend. */
  connectedTools?: string[];
  /** slug -> display name, from the product's tool catalog. */
  toolNames?: Record<string, string>;
};
