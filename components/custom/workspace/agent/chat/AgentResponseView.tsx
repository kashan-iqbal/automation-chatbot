"use client";

import { Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useChat } from "@/components/custom/workspace/agent/chat/ChatProvider";
import { useRoutines } from "@/components/custom/workspace/agent/RoutinesProvider";
import { RoutineCard } from "@/components/custom/workspace/agent/chat/RoutineCard";
import {
  ToolSuggestionCard,
  type ToolCard,
} from "@/components/custom/workspace/agent/chat/ToolSuggestionCard";
import type { ChatMessage } from "@/components/custom/workspace/agent/types";
import { toDisplayText } from "@/lib/agent-reply";

/** Quick replies for a single clarification question. */
function Suggestions({ values }: { values: string[] }) {
  const { send, isSending } = useChat();

  if (values.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <Button
          key={value}
          type="button"
          variant="outline"
          size="sm"
          disabled={isSending}
          onClick={() => void send(value)}
        >
          {value}
        </Button>
      ))}
    </div>
  );
}

/**
 * Renders one assistant turn. Falls back to plain text when the message has no
 * structured response - older turns and provider hiccups both land there.
 */
export function AgentResponseView({ message }: { message: ChatMessage }) {
  const {
    send,
    isSending,
    createRoutine,
    savingRoutineFor,
    savedRoutineFor,
    updatedRoutineFor,
    latestRoutineMessageId,
    connectedTools,
    markConnected,
    markDisconnected,
    disconnectedTools,
    agentId,
  } = useChat();
  // An edit started from the Schedule tab turns the card into an updater.
  const { editing } = useRoutines();
  const response = message.response;

  // Both texts go through the same guard. The server already strips model
  // envelopes, but turns stored before it did would otherwise still render a
  // wall of JSON, and a future parser gap would reach the user unchecked.
  if (!response) {
    return (
      <p className="whitespace-pre-wrap">{toDisplayText(message.content)}</p>
    );
  }

  const toolCards: ToolCard[] = (
    response.type === "confirmation_required" && response.routine
      ? response.routine.tools
      : response.suggestedTools
  ).map((tool) => ({
    slug: tool.slug,
    name: message.toolNames?.[tool.slug] ?? tool.slug,
    reason: tool.reason,
    // Either the server said so, or it was connected from a card just now.
    // A disconnect in this session wins over whatever the server last said.
    isConnected:
      !disconnectedTools.includes(tool.slug) &&
      ((message.connectedTools?.includes(tool.slug) ?? false) ||
        connectedTools.includes(tool.slug)),
  }));

  const allConnected = toolCards.every((tool) => tool.isConnected);

  return (
    <div className="space-y-3">
      <p className="whitespace-pre-wrap">{toDisplayText(response.message)}</p>

      {response.type === "connection_required" && toolCards.length > 0 ? (
        <div className="space-y-2">
          {toolCards.map((tool) => (
            <ToolSuggestionCard
              key={tool.slug}
              tool={tool}
              agentId={agentId}
              onConnected={markConnected}
              onDisconnected={markDisconnected}
            />
          ))}
          <p className="text-xs text-muted-foreground">
            Connecting opens the provider in a new tab.
          </p>
        </div>
      ) : null}

      {response.type === "selection_required" && response.selection ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">{response.selection.prompt}</p>
          <div className="flex flex-wrap gap-1.5">
            {response.selection.options.map((option) => (
              <Button
                key={option.id}
                type="button"
                variant="outline"
                size="sm"
                disabled={isSending}
                title={option.description}
                // The id goes back verbatim so the backend keeps its reference.
                onClick={() =>
                  void send(`${option.label} (id: ${option.id})`)
                }
              >
                {option.label}
              </Button>
            ))}
          </div>
          {response.selection.allowCustom ? (
            <p className="text-xs text-muted-foreground">
              Or type your own below.
            </p>
          ) : null}
        </div>
      ) : null}

      {response.type === "clarification_required" && response.question ? (
        <Suggestions values={response.question.suggestions} />
      ) : null}

      {(response.type === "confirmation_required" ||
        response.type === "completed") &&
      response.routine ? (
        <RoutineCard
          routine={response.routine}
          toolCards={toolCards}
          allConnected={allConnected}
          isEditing={
            (Boolean(editing) && message.id === latestRoutineMessageId) ||
            updatedRoutineFor.includes(message.id)
          }
          agentId={agentId}
          onToolConnected={markConnected}
          onToolDisconnected={markDisconnected}
          isSaving={savingRoutineFor === message.id}
          isSaved={savedRoutineFor.includes(message.id)}
          onCreateRoutine={() => void createRoutine(message.id)}
        />
      ) : null}

      {response.state.assumptions.length > 0 &&
      response.type === "confirmation_required" ? (
        <div className="flex items-start gap-2 rounded-lg border px-3 py-2">
          <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <div className="text-xs text-muted-foreground">
            <p className="font-medium">Assumed</p>
            <ul>
              {response.state.assumptions.map((assumption) => (
                <li key={assumption.field}>
                  {assumption.field}: {assumption.value}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default AgentResponseView;
