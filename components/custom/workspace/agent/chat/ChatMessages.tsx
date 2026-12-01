"use client";

import * as React from "react";
import { RotateCcw, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AgentAvatar } from "@/components/custom/workspace/agent/AgentAvatar";
import { AgentResponseView } from "@/components/custom/workspace/agent/chat/AgentResponseView";
import { useChat } from "@/components/custom/workspace/agent/chat/ChatProvider";
import type { ChatMessage } from "@/components/custom/workspace/agent/types";

/** Three dots while the agent is composing a reply. */
function TypingIndicator({ avatar }: { avatar: string }) {
  return (
    <div className="flex gap-2.5">
      <AgentAvatar
        src={avatar}
        className="mt-0.5 size-6 shrink-0"
        iconClassName="size-3"
      />
      <div
        className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-muted px-3.5 py-3"
        role="status"
        aria-label="The agent is replying"
      >
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

/** One bubble; user and agent get distinct styling. */
function ChatBubble({
  message,
  avatar,
  onRetry,
}: {
  message: ChatMessage;
  avatar: string;
  onRetry: (id: string) => void;
}) {
  if (message.role === "user") {
    const isPending = message.status === "sending";
    const hasFailed = message.status === "failed";

    return (
      <div className="flex flex-col items-end gap-1">
        <div
          data-pending={isPending}
          data-failed={hasFailed}
          className="max-w-[80%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm whitespace-pre-wrap text-primary-foreground data-[failed=true]:bg-destructive/15 data-[pending=true]:opacity-60 data-[failed=true]:text-foreground"
        >
          {message.content}
        </div>

        {hasFailed ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-destructive">Not sent</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => onRetry(message.id)}
            >
              <RotateCcw />
              Retry
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex gap-2.5">
      <AgentAvatar
        src={avatar}
        className="mt-0.5 size-6 shrink-0"
        iconClassName="size-3"
      />
      <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3.5 py-2 text-sm">
        <AgentResponseView message={message} />
      </div>
    </div>
  );
}

/** Shown before the first message is sent. */
function EmptyState({ name }: { name: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Sparkles className="size-5" />
      </span>
      <p className="text-sm font-medium">Start a conversation</p>
      <p className="max-w-xs text-xs text-muted-foreground">
        Send {name} a message and it will reply using its description and
        instructions.
      </p>
    </div>
  );
}

/** Scrollable conversation area. */
export function ChatMessages({
  avatar,
  agentName,
}: {
  avatar: string;
  agentName: string;
}) {
  const { messages, isSending, retry } = useChat();
  const bottomRef = React.useRef<HTMLDivElement>(null);

  // Keep the newest turn in view as the conversation grows.
  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, isSending]);

  const awaitingReply =
    isSending && messages.at(-1)?.role === "user" &&
    messages.at(-1)?.status !== "failed";

  return (
    <div className="flex-1 overflow-y-auto px-5 py-6">
      {messages.length === 0 && !isSending ? (
        <EmptyState name={agentName} />
      ) : (
        <div className="mx-auto flex max-w-2xl flex-col gap-5">
          {messages.map((message) => (
            <ChatBubble
              key={message.id}
              message={message}
              avatar={avatar}
              onRetry={retry}
            />
          ))}

          {awaitingReply ? <TypingIndicator avatar={avatar} /> : null}

          <div ref={bottomRef} />
        </div>
      )}
    </div>
  );
}
