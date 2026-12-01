"use client";

import { useAgent } from "@/components/custom/workspace/agent/AgentProvider";
import { ChatComposer } from "@/components/custom/workspace/agent/chat/ChatComposer";
import { ChatHeader } from "@/components/custom/workspace/agent/chat/ChatHeader";
import { ChatMessages } from "@/components/custom/workspace/agent/chat/ChatMessages";

/** Centre column: header, conversation, composer. */
export function AgentChat() {
  // Reads the draft, so edits in the config panel show up here as you type.
  const { draft } = useAgent();

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <ChatHeader name={draft.name} avatar={draft.agentImage} />
      <ChatMessages avatar={draft.agentImage} agentName={draft.name} />
      <ChatComposer />
    </section>
  );
}
