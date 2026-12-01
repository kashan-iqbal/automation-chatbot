"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import axios from "axios";

import { toast } from "@/components/ui/toast";
import { useOptionalWorkspaceAgents } from "@/components/custom/workspace/WorkspaceAgentsProvider";
import type { AgentSummary } from "@/components/custom/workspace/agent/types";
import { validateDescription, validateName } from "@/lib/agent";

/** The fields the config panel can edit. Add future fields here. */
export type AgentDraft = {
  name: string;
  description: string;
  agentImage: string;
};

type AgentContextValue = {
  /** Last state confirmed by the server. */
  agent: AgentSummary;
  /** What the panel is currently showing, saved or not. */
  draft: AgentDraft;
  setDraft: (changes: Partial<AgentDraft>) => void;
  isDirty: boolean;
  isSaving: boolean;
  /** Field-level validation message, keyed by field name. */
  fieldError: { field: string; message: string } | null;
  save: () => Promise<void>;
};

const AgentContext = React.createContext<AgentContextValue | null>(null);

const toDraft = (agent: AgentSummary): AgentDraft => ({
  name: agent.name,
  description: agent.description,
  agentImage: agent.agentImage,
});

/**
 * Holds the agent being viewed so every part of the page reads one source of
 * truth: typing a new name in the config panel updates the chat header (and
 * the sidebar) on the same render, before anything is saved.
 */
export function AgentProvider({
  agent: initialAgent,
  children,
}: {
  agent: AgentSummary;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const workspace = useOptionalWorkspaceAgents();

  const [agent, setAgent] = React.useState(initialAgent);
  const [draft, setDraftState] = React.useState<AgentDraft>(() =>
    toDraft(initialAgent)
  );
  const [isSaving, setIsSaving] = React.useState(false);
  const [fieldError, setFieldError] = React.useState<{
    field: string;
    message: string;
  } | null>(null);

  // Navigating between agents re-renders this provider with new props.
  React.useEffect(() => {
    setAgent(initialAgent);
    setDraftState(toDraft(initialAgent));
    setFieldError(null);
  }, [initialAgent]);

  const setDraft = React.useCallback((changes: Partial<AgentDraft>) => {
    setDraftState((current) => ({ ...current, ...changes }));
    setFieldError(null);
  }, []);

  const isDirty =
    draft.name !== agent.name ||
    draft.description !== agent.description ||
    draft.agentImage !== agent.agentImage;

  const save = React.useCallback(async () => {
    if (isSaving) return;

    const name = draft.name.trim();
    const description = draft.description.trim();

    const invalid = validateName(name) ?? validateDescription(description);
    if (invalid) {
      setFieldError(invalid);
      toast.add({
        title: "Could not save",
        description: invalid.message,
        type: "error",
      });
      return;
    }

    setIsSaving(true);

    try {
      const { data } = await axios.put<{ agent: AgentSummary }>(
        `/api/agent/${agent.id}`,
        { name, description, agentImage: draft.agentImage }
      );

      const saved = data.agent;
      setAgent(saved);
      setDraftState(toDraft(saved));

      // Push the new values into the sidebar list straight away.
      workspace?.upsertAgent(saved);
      // Keep the server-rendered copy of this page in step too.
      router.refresh();

      toast.add({
        title: "Changes saved",
        description: `${saved.name} has been updated.`,
        type: "success",
      });
    } catch (error) {
      let message = "Something went wrong. Please try again.";

      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const data = error.response?.data as
          | { message?: string; field?: string }
          | undefined;

        if (status === 401) {
          message = "Your session expired. Please sign in again.";
        } else if (status === 404) {
          message = "This agent no longer exists.";
        } else if (data?.message) {
          message = data.message;
          if (data.field) {
            setFieldError({ field: data.field, message: data.message });
          }
        } else if (error.code === "ERR_NETWORK") {
          message = "Network error - check your connection and try again.";
        }
      }

      console.error("Failed to save agent:", error);
      toast.add({
        title: "Could not save",
        description: message,
        type: "error",
      });
    } finally {
      setIsSaving(false);
    }
  }, [agent.id, draft, isSaving, router, workspace]);

  const value = React.useMemo<AgentContextValue>(
    () => ({ agent, draft, setDraft, isDirty, isSaving, fieldError, save }),
    [agent, draft, setDraft, isDirty, isSaving, fieldError, save]
  );

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

export function useAgent() {
  const context = React.useContext(AgentContext);

  if (!context) {
    throw new Error("useAgent must be used inside <AgentProvider>");
  }

  return context;
}
