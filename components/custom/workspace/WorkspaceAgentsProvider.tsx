"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import axios from "axios";

export type WorkspaceAgent = {
  /** uuid */
  id: string;
  name: string;
  description: string;
  agentImage: string;
  createdAt: string;
};

type WorkspaceAgentsValue = {
  agents: WorkspaceAgent[];
  isLoading: boolean;
  error: string | null;
  /** Re-read the list from the server. */
  refresh: () => Promise<void>;
  /** Replace one agent in place (or prepend it) without a round-trip. */
  upsertAgent: (agent: WorkspaceAgent) => void;
  /** Drop one agent from the list without a round-trip. */
  removeAgent: (agentId: string) => void;
};

const WorkspaceAgentsContext =
  React.createContext<WorkspaceAgentsValue | null>(null);

/**
 * Owns the signed-in user's agent list for the whole workspace.
 *
 * Anything that changes an agent calls `upsertAgent`, so every consumer -
 * the sidebar, the chat header, the config panel - updates in the same
 * render rather than waiting for a refetch.
 */
export function WorkspaceAgentsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { status } = useSession();

  const [agents, setAgents] = React.useState<WorkspaceAgent[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError(null);

    try {
      const { data } = await axios.get<{ agents: WorkspaceAgent[] }>(
        "/api/agent",
        { signal }
      );
      setAgents(data.agents ?? []);
    } catch (err) {
      // A request dropped by a navigation or a hot reload is not a failure
      // worth showing; it reports as ERR_NETWORK rather than a cancel.
      if (axios.isCancel(err) || signal?.aborted) return;

      const data = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)
        : undefined;

      console.error("Failed to load agents:", err);
      // Prefer the server's reason - a database outage reads very
      // differently from an empty account.
      setError(data?.message ?? "Could not load your agents.");
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (status === "loading") return;

    if (status !== "authenticated") {
      setAgents([]);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [status, pathname, load]);

  const upsertAgent = React.useCallback((agent: WorkspaceAgent) => {
    setAgents((current) => {
      const index = current.findIndex((item) => item.id === agent.id);
      if (index === -1) return [agent, ...current];

      const next = [...current];
      next[index] = { ...next[index], ...agent };
      return next;
    });
  }, []);

  const removeAgent = React.useCallback((agentId: string) => {
    setAgents((current) => current.filter((item) => item.id !== agentId));
  }, []);

  const value = React.useMemo<WorkspaceAgentsValue>(
    () => ({
      agents,
      isLoading,
      error,
      refresh: () => load(),
      upsertAgent,
      removeAgent,
    }),
    [agents, isLoading, error, load, upsertAgent, removeAgent]
  );

  return (
    <WorkspaceAgentsContext.Provider value={value}>
      {children}
    </WorkspaceAgentsContext.Provider>
  );
}

export function useWorkspaceAgents() {
  const context = React.useContext(WorkspaceAgentsContext);

  if (!context) {
    throw new Error(
      "useWorkspaceAgents must be used inside <WorkspaceAgentsProvider>"
    );
  }

  return context;
}

/**
 * Same context, but safe to call where the provider may be absent.
 * Returns null instead of throwing.
 */
export function useOptionalWorkspaceAgents() {
  return React.useContext(WorkspaceAgentsContext);
}
