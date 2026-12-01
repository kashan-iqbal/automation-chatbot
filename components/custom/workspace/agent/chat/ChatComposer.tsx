"use client";

import * as React from "react";
import { AlertCircle, Loader2, PencilLine, Send, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_MESSAGE_LENGTH,
  useChat,
} from "@/components/custom/workspace/agent/chat/ChatProvider";
import { useRoutines } from "@/components/custom/workspace/agent/RoutinesProvider";

/** Prompt input pinned to the bottom of the chat column. */
export function ChatComposer() {
  const {
    input,
    setInput,
    isSending,
    canSend,
    send,
    error,
    dismissError,
    composerRef,
  } = useChat();
  const { editing, cancelEditing } = useRoutines();

  const length = input.trim().length;
  const isTooLong = length > MAX_MESSAGE_LENGTH;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter adds a newline. Ignore IME composition so
    // typing in Chinese, Japanese or Korean does not submit mid-word.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
      return;
    }

    event.preventDefault();
    void send();
  };

  return (
    <div className="shrink-0 border-t px-5 py-4">
      <div className="mx-auto w-full max-w-2xl space-y-2">
        {editing ? (
          <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
            <PencilLine className="size-4 shrink-0 text-primary" />
            <p className="flex-1 text-xs">
              Editing <span className="font-medium">{editing.name}</span> -
              confirm the routine card to save your changes.
            </p>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Stop editing this routine"
              onClick={cancelEditing}
            >
              <X />
            </Button>
          </div>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
            <p className="flex-1 text-xs text-destructive">{error}</p>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Dismiss error"
              onClick={dismissError}
            >
              <X />
            </Button>
          </div>
        ) : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="flex items-end gap-2"
        >
          <Textarea
            ref={composerRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask your agent anything..."
            rows={1}
            aria-label="Message"
            aria-invalid={isTooLong}
            disabled={isSending}
            className="max-h-40 min-h-9 resize-none"
          />
          <Button
            type="submit"
            size="icon"
            aria-label={isSending ? "Sending message" : "Send message"}
            disabled={!canSend}
          >
            {isSending ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </form>

        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>Enter to send, Shift + Enter for a new line</span>
          {length > MAX_MESSAGE_LENGTH * 0.8 ? (
            <span className={isTooLong ? "text-destructive" : undefined}>
              {length}/{MAX_MESSAGE_LENGTH}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
