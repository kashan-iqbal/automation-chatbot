"use client";

import * as React from "react";
import axios from "axios";

import { toast } from "@/components/ui/toast";
import { useChat } from "@/components/custom/workspace/agent/chat/ChatProvider";

export type VmState = "none" | "running" | "paused";

/** Matches DESKTOP_IDLE_MS in lib/e2b/desktop.ts. */
export const VM_IDLE_MS = 2 * 60 * 1000;

/** Comfortably inside the sandbox's own timeout. */
const KEEPALIVE_MS = 45 * 1000;

/**
 * How often the browser re-checks the desktop while the agent is working.
 *
 * The agent starts the VM server-side, so without this the panel would still
 * read "Off" while the desktop was actually browsing. Four seconds is inside
 * the ten-to-fifteen second lag that is acceptable here, and the poll is the
 * `light` form that runs nothing inside the sandbox.
 */
const AGENT_POLL_MS = 4000;

/**
 * Grace period after the agent stops working, before the idle clock starts.
 *
 * The point of the live preview is watching what was done on your behalf, so
 * the desktop must not vanish the instant the answer lands.
 */
const COOLDOWN_MS = 15 * 1000;

type VmSession = {
  configured: boolean;
  sandboxId?: string;
  state: VmState;
  streamUrl: string | null;
};

type VmContextValue = {
  configured: boolean;
  state: VmState;
  streamUrl: string | null;
  /** A start, pause or end is in flight. */
  isBusy: boolean;
  isLoading: boolean;
  error: string | null;
  /** The fullscreen desktop is open. */
  isOpen: boolean;
  /** True while the agent itself is working in the desktop. */
  isAgentDriving: boolean;
  /** Seconds until an idle desktop pauses itself, or null when not counting. */
  idleSecondsLeft: number | null;
  /** Resumes or creates the desktop, then shows it fullscreen. */
  open: () => Promise<void>;
  close: () => void;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  end: () => Promise<void>;
};

const VmContext = React.createContext<VmContextValue | null>(null);

function describeError(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined;
    if (error.code === "ECONNABORTED")
      return "The VM took too long to respond. Try again.";
    if (data?.message) return data.message;
  }

  return fallback;
}

/**
 * Owns the agent's VM desktop.
 *
 * The desktop is shown in the config panel and, when opened, fullscreen over
 * the app - both read from here so there is one notion of whether the VM is
 * running, and one idle timer rather than one per component.
 */
export function VmProvider({
  agentId,
  children,
}: {
  agentId: string;
  children: React.ReactNode;
}) {
  // The agent drives the VM server-side, so an in-flight chat turn is the
  // only signal this page has that the desktop may be working.
  const { isSending } = useChat();

  const [configured, setConfigured] = React.useState(true);
  const [state, setState] = React.useState<VmState>("none");
  const [streamUrl, setStreamUrl] = React.useState<string | null>(null);
  const [isBusy, setIsBusy] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [isOpen, setIsOpen] = React.useState(false);
  const [idleSecondsLeft, setIdleSecondsLeft] = React.useState<number | null>(
    null
  );

  const unmountedRef = React.useRef(false);
  React.useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const apply = React.useCallback((session: VmSession) => {
    setConfigured(session.configured);
    setState(session.state);
    setStreamUrl(session.streamUrl);
  }, []);

  // Initial state. This read never wakes a paused sandbox, so opening the
  // page does not start a VM the user did not ask for.
  React.useEffect(() => {
    const controller = new AbortController();

    (async () => {
      setIsLoading(true);

      try {
        const { data } = await axios.get<VmSession>(`/api/agent/${agentId}/vm`, {
          signal: controller.signal,
          timeout: 60_000,
        });

        apply(data);
      } catch (err) {
        if (axios.isCancel(err) || controller.signal.aborted) return;
        console.error("Failed to read the VM state:", err);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    })();

    return () => controller.abort();
  }, [agentId, apply]);

  const act = React.useCallback(
    async (action: "start" | "pause" | "end") => {
      setIsBusy(true);
      setError(null);

      try {
        const { data } = await axios.post<VmSession>(
          `/api/agent/${agentId}/vm`,
          { action },
          // Creating or resuming a sandbox is slow the first time.
          { timeout: 120_000 }
        );

        if (unmountedRef.current) return;
        apply(data);
      } catch (err) {
        if (unmountedRef.current) return;

        const message = describeError(
          err,
          "The VM desktop did not respond. Please try again."
        );

        console.error(`VM "${action}" failed:`, err);
        setError(message);
        toast.add({ title: "VM desktop", description: message, type: "error" });
      } finally {
        if (!unmountedRef.current) setIsBusy(false);
      }
    },
    [agentId, apply]
  );

  const start = React.useCallback(() => act("start"), [act]);
  const pause = React.useCallback(() => act("pause"), [act]);

  const end = React.useCallback(async () => {
    setIsOpen(false);
    await act("end");
  }, [act]);

  const open = React.useCallback(async () => {
    // Resume first, so the overlay never opens onto a dead stream.
    if (state !== "running" || !streamUrl) await start();
    if (!unmountedRef.current) setIsOpen(true);
  }, [start, state, streamUrl]);

  const close = React.useCallback(() => setIsOpen(false), []);

  /**
   * Keep-alive while the desktop is open.
   *
   * The stream is a cross-origin frame, so this page cannot see clicks inside
   * it. Having it open is therefore treated as using it - which is also what
   * the user would expect.
   */
  React.useEffect(() => {
    // Having it open counts as using it - and so does the agent working in
    // it, which is otherwise invisible to this page.
    if ((!isOpen && !isSending) || state !== "running") return;

    const ping = () => {
      void axios
        .post(`/api/agent/${agentId}/vm`, { action: "keepalive" })
        .catch(() => {
          // A missed ping is not fatal; the next one will do.
        });
    };

    ping();
    const timer = setInterval(ping, KEEPALIVE_MS);

    return () => clearInterval(timer);
  }, [agentId, isOpen, isSending, state]);

  /**
   * Watches the desktop while the agent is working.
   *
   * The agent starts and drives the VM on the server, so nothing here would
   * otherwise change: the panel would keep saying "Off" while the browser was
   * visibly loading pages. Polling flips the card to the live stream within a
   * few seconds of the agent touching it.
   */
  React.useEffect(() => {
    if (!isSending || !configured) return;

    let cancelled = false;

    const check = async () => {
      try {
        const { data } = await axios.get<VmSession>(
          `/api/agent/${agentId}/vm`,
          { params: { light: 1 }, timeout: 20_000 }
        );

        if (!cancelled) apply(data);
      } catch {
        // A missed poll just means the card updates on the next tick.
      }
    };

    void check();
    const timer = setInterval(() => void check(), AGENT_POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [agentId, apply, configured, isSending]);

  // When the agent stops working, the desktop stays up for a grace period so
  // the user can still see what it did.
  const [busyUntil, setBusyUntil] = React.useState(0);
  React.useEffect(() => {
    if (isSending) return;
    setBusyUntil(Date.now() + COOLDOWN_MS);
  }, [isSending]);

  /**
   * Pause after two minutes with the desktop closed.
   *
   * Pausing keeps the sandbox's memory, so resuming puts the user back in
   * front of the same windows, still signed in to whatever they opened.
   */
  React.useEffect(() => {
    if (isOpen || isSending || state !== "running") {
      setIdleSecondsLeft(null);
      return;
    }

    // The clock starts after the cooldown, never during it.
    const pauseAt = Math.max(Date.now(), busyUntil) + VM_IDLE_MS;
    setIdleSecondsLeft(Math.round(VM_IDLE_MS / 1000));

    const timer = setInterval(() => {
      const remaining = Math.max(0, pauseAt - Date.now());
      setIdleSecondsLeft(Math.round(remaining / 1000));

      if (remaining <= 0) {
        clearInterval(timer);
        setIdleSecondsLeft(null);
        void act("pause");
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [act, busyUntil, isOpen, isSending, state]);

  // Escape closes the fullscreen desktop.
  React.useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const isAgentDriving = isSending && state === "running";

  const value = React.useMemo<VmContextValue>(
    () => ({
      configured,
      state,
      streamUrl,
      isBusy,
      isLoading,
      error,
      isOpen,
      isAgentDriving,
      idleSecondsLeft,
      open,
      close,
      start,
      pause,
      end,
    }),
    [
      configured,
      state,
      streamUrl,
      isBusy,
      isLoading,
      error,
      isOpen,
      isAgentDriving,
      idleSecondsLeft,
      open,
      close,
      start,
      pause,
      end,
    ]
  );

  return <VmContext.Provider value={value}>{children}</VmContext.Provider>;
}

export function useVm() {
  const context = React.useContext(VmContext);

  if (!context) {
    throw new Error("useVm must be used inside <VmProvider>");
  }

  return context;
}
