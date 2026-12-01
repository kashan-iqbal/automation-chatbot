"use client";

import * as React from "react";
import axios from "axios";

import { toast } from "@/components/ui/toast";
import type { AgentResponse } from "@/lib/openai/agent-responce-schema";
import { useRoutines } from "@/components/custom/workspace/agent/RoutinesProvider";
import type { ChatMessage } from "@/components/custom/workspace/agent/types";

/** Matches MAX_MESSAGE_LENGTH in app/api/agent/chat/route.ts. */
export const MAX_MESSAGE_LENGTH = 4000;

type ApiMessage = {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  response?: AgentResponse | null;
};

type ChatContextValue = {
  messages: ChatMessage[];
  input: string;
  setInput: (value: string) => void;
  /** A request is in flight. */
  isSending: boolean;
  /** Last failure, already turned into something a person can read. */
  error: string | null;
  dismissError: () => void;
  /** True when the current input can be sent. */
  canSend: boolean;
  /** Sends the composer text, or `value` when a UI control supplies one. */
  send: (value?: string) => Promise<void>;
  /** The composer textarea, so other panels can hand it the cursor. */
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  /** Focuses the composer and puts the caret at the end of the text. */
  focusComposer: () => void;
  /** Re-send a user message that failed. */
  retry: (messageId: string) => Promise<void>;
  /** Saves the routine drafted in the given assistant message. */
  createRoutine: (messageId: string) => Promise<void>;
  /** Message id whose routine is currently being saved. */
  savingRoutineFor: string | null;
  /** Message ids whose routines are already saved. */
  savedRoutineFor: string[];
  /** Message ids whose routines updated an existing routine. */
  updatedRoutineFor: string[];
  /**
   * The newest assistant turn carrying a routine draft. Only this card acts
   * on an edit started from the Schedule tab.
   */
  latestRoutineMessageId: string | null;
  /** slug -> display name, from the product's tool catalog. */
  toolNames: Record<string, string>;
  /** Toolkits connected during this session, on top of what the server sent. */
  connectedTools: string[];
  /** Called by a tool card once its toolkit is authorized. */
  markConnected: (slug: string) => void;
  /** Called by a tool card once its toolkit is disconnected. */
  markDisconnected: (slug: string) => void;
  /** Toolkits disconnected during this session. */
  disconnectedTools: string[];
  /** The agent this conversation belongs to. */
  agentId: string;
};

const ChatContext = React.createContext<ChatContextValue | null>(null);

const localId = () =>
  `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** The browser's timezone, so schedules default to the user's local time. */
const browserTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

/** Turns any failure into one sentence the user can act on. */
function describeError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data as { message?: string } | undefined;

    if (status === 401) return "Your session expired. Please sign in again.";
    if (status === 404) return "This agent no longer exists.";
    if (status === 503)
      return "The chat service is not configured yet. Add a DeepSeek API key.";
    if (status === 429) return "Too many requests. Wait a moment and retry.";
    if (error.code === "ECONNABORTED")
      return "The agent took too long to reply. Please try again.";
    if (error.code === "ERR_NETWORK")
      return "Network error - check your connection and try again.";
    if (data?.message) return data.message;
  }

  return "Something went wrong. Please try again.";
}

/**
 * Owns the conversation for one agent: optimistic sends, in-flight state,
 * failures, retries and saving a confirmed routine. The composer, the message
 * list and the Generative UI all read from here.
 */
export function ChatProvider({
  agentId,
  initialMessages,
  toolNames = {},
  children,
}: {
  agentId: string;
  initialMessages: ChatMessage[];
  /** slug -> display name, from the product's tool catalog. */
  toolNames?: Record<string, string>;
  children: React.ReactNode;
}) {
  const [messages, setMessages] = React.useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = React.useState("");
  const [isSending, setIsSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savingRoutineFor, setSavingRoutineFor] = React.useState<string | null>(
    null
  );
  const [savedRoutineFor, setSavedRoutineFor] = React.useState<string[]>([]);
  const [updatedRoutineFor, setUpdatedRoutineFor] = React.useState<string[]>(
    []
  );
  const [connectedTools, setConnectedTools] = React.useState<string[]>([]);

  const [disconnectedTools, setDisconnectedTools] = React.useState<string[]>([]);

  const composerRef = React.useRef<HTMLTextAreaElement | null>(null);

  /**
   * The Schedule tab lives in the other column, so pre-filling the composer
   * on its own looks like nothing happened. Moving the caret there is what
   * makes the button's effect visible.
   */
  const focusComposer = React.useCallback(() => {
    // After the state update that set the text, so the caret lands at its end.
    requestAnimationFrame(() => {
      const element = composerRef.current;
      if (!element) return;

      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    });
  }, []);

  // Routines live one level up so the Schedule tab and the chat share them.
  const { saveDraft } = useRoutines();

  const markConnected = React.useCallback((slug: string) => {
    setConnectedTools((current) =>
      current.includes(slug) ? current : [...current, slug]
    );
    setDisconnectedTools((current) => current.filter((item) => item !== slug));
  }, []);

  const markDisconnected = React.useCallback((slug: string) => {
    setDisconnectedTools((current) =>
      current.includes(slug) ? current : [...current, slug]
    );
    setConnectedTools((current) => current.filter((item) => item !== slug));
  }, []);

  const toChatMessage = React.useCallback(
    (message: ApiMessage, connectedTools: string[]): ChatMessage => ({
      id: message.id,
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.content,
      createdAt: message.createdAt,
      status: "sent",
      response: message.response ?? null,
      connectedTools,
      toolNames,
    }),
    [toolNames]
  );

  // Always points at the latest server-rendered history.
  const initialRef = React.useRef(initialMessages);
  initialRef.current = initialMessages;

  // Reset only when the agent changes. Keying this on the prop itself would
  // also fire on every router.refresh() - for example after saving the config
  // panel - and would throw away an in-flight or failed message.
  React.useEffect(() => {
    setMessages(initialRef.current);
    setInput("");
    setError(null);
    setSavedRoutineFor([]);
    setUpdatedRoutineFor([]);
    setConnectedTools([]);
    setDisconnectedTools([]);
  }, [agentId]);

  // Abort an in-flight request if the user leaves the page.
  const abortRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => abortRef.current?.abort(), []);

  const deliver = React.useCallback(
    async (content: string, pendingId: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setIsSending(true);
      setError(null);

      try {
        const { data } = await axios.post<{
          reply: string;
          response?: AgentResponse | null;
          connectedTools?: string[];
          messages: ApiMessage[];
        }>(
          "/api/agent/chat",
          { agentId, message: content, timezone: browserTimezone() },
          {
            signal: controller.signal,
            // Must exceed the route's maxDuration (120s) or the browser
            // abandons a request the server is still answering - which is
            // what produced "timeout of 65000ms exceeded" at 65s.
            timeout: 130_000,
          }
        );

        const connectedTools = data.connectedTools ?? [];
        const confirmed = (data.messages ?? []).map((message) =>
          toChatMessage(message, connectedTools)
        );

        setMessages((current) => {
          // Swap the optimistic bubble for the stored rows.
          const withoutPending = current.filter(
            (message) => message.id !== pendingId
          );

          if (confirmed.length > 0) return [...withoutPending, ...confirmed];

          // Defensive: the reply arrived but the rows did not come back.
          return [
            ...withoutPending,
            {
              id: localId(),
              role: "user",
              content,
              createdAt: new Date().toISOString(),
              status: "sent",
            },
            {
              id: localId(),
              role: "assistant",
              content: data.reply ?? "",
              createdAt: new Date().toISOString(),
              status: "sent",
              response: data.response ?? null,
              connectedTools,
              toolNames,
            },
          ];
        });
      } catch (err) {
        // Leaving the page is not a failure worth reporting.
        if (axios.isCancel(err)) return;

        const message = describeError(err);
        console.error("Failed to send message:", err);

        setMessages((current) =>
          current.map((item) =>
            item.id === pendingId ? { ...item, status: "failed" } : item
          )
        );
        setError(message);
        toast.add({
          title: "Message not sent",
          description: message,
          type: "error",
        });
      } finally {
        abortRef.current = null;
        setIsSending(false);
      }
    },
    [agentId, toChatMessage, toolNames]
  );

  const trimmedInput = input.trim();
  const canSend =
    trimmedInput.length > 0 &&
    trimmedInput.length <= MAX_MESSAGE_LENGTH &&
    !isSending;

  const send = React.useCallback(
    async (value?: string) => {
      const content = (value ?? input).trim();
      if (!content || isSending || content.length > MAX_MESSAGE_LENGTH) return;

      const pendingId = localId();

      setMessages((current) => [
        ...current,
        {
          id: pendingId,
          role: "user",
          content,
          createdAt: new Date().toISOString(),
          status: "sending",
        },
      ]);
      // Only clear the composer when it was the source.
      if (value === undefined) setInput("");

      await deliver(content, pendingId);
    },
    [deliver, input, isSending]
  );

  const retry = React.useCallback(
    async (messageId: string) => {
      if (isSending) return;

      const failed = messages.find((message) => message.id === messageId);
      if (!failed || failed.status !== "failed") return;

      setMessages((current) =>
        current.map((message) =>
          message.id === messageId
            ? { ...message, status: "sending" }
            : message
        )
      );

      await deliver(failed.content, messageId);
    },
    [deliver, isSending, messages]
  );

  const latestRoutineMessageId = React.useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].response?.routine) return messages[index].id;
    }

    return null;
  }, [messages]);

  /**
   * Confirms the routine drafted in one assistant turn.
   *
   * The provider decides whether that means creating a new routine or
   * updating the one being edited, so this only tracks per-message UI state.
   */
  const createRoutine = React.useCallback(
    async (messageId: string) => {
      if (savingRoutineFor || savedRoutineFor.includes(messageId)) return;

      const routine = messages.find((message) => message.id === messageId)
        ?.response?.routine;

      if (!routine) return;

      setSavingRoutineFor(messageId);

      try {
        const outcome = await saveDraft(routine, {
          asUpdate: messageId === latestRoutineMessageId,
        });

        if (!outcome) return;

        setSavedRoutineFor((current) => [...current, messageId]);
        if (outcome === "updated") {
          setUpdatedRoutineFor((current) => [...current, messageId]);
        }
      } finally {
        setSavingRoutineFor(null);
      }
    },
    [
      latestRoutineMessageId,
      messages,
      saveDraft,
      savedRoutineFor,
      savingRoutineFor,
    ]
  );

  const value = React.useMemo<ChatContextValue>(
    () => ({
      messages,
      input,
      setInput,
      isSending,
      error,
      dismissError: () => setError(null),
      canSend,
      send,
      retry,
      composerRef,
      focusComposer,
      createRoutine,
      savingRoutineFor,
      savedRoutineFor,
      updatedRoutineFor,
      latestRoutineMessageId,
      toolNames,
      connectedTools,
      markConnected,
      markDisconnected,
      disconnectedTools,
      agentId,
    }),
    [
      messages,
      input,
      isSending,
      error,
      canSend,
      send,
      retry,
      focusComposer,
      createRoutine,
      savingRoutineFor,
      savedRoutineFor,
      updatedRoutineFor,
      latestRoutineMessageId,
      toolNames,
      connectedTools,
      markConnected,
      markDisconnected,
      disconnectedTools,
      agentId,
    ]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const context = React.useContext(ChatContext);

  if (!context) {
    throw new Error("useChat must be used inside <ChatProvider>");
  }

  return context;
}
