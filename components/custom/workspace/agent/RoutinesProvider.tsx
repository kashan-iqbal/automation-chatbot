"use client";

import * as React from "react";
import axios from "axios";

import { toast } from "@/components/ui/toast";
import type { RoutineDraft } from "@/lib/openai/agent-responce-schema";
import type { RoutineRecord, RoutineRunRecord } from "@/lib/routine";

type RoutinesContextValue = {
  /** Saved routines for this agent, newest first. */
  routines: RoutineRecord[];
  isLoading: boolean;
  /** The routine currently being edited through the chat, if any. */
  editing: RoutineRecord | null;
  /** Puts a routine into edit mode - the chat card then updates it. */
  startEditing: (routine: RoutineRecord) => void;
  cancelEditing: () => void;
  /**
   * Saves a draft confirmed in the chat. Updates the routine being edited
   * when `asUpdate` is set, and creates a new one otherwise. Resolves to what
   * it did, or null when nothing was stored.
   */
  saveDraft: (
    draft: RoutineDraft,
    options?: { asUpdate?: boolean }
  ) => Promise<"created" | "updated" | null>;
  removeRoutine: (routineId: string) => Promise<void>;
  /** Routine id currently being deleted. */
  deletingId: string | null;
  /** Pauses or resumes a routine without deleting it. */
  setRoutineActive: (routineId: string, isActive: boolean) => Promise<void>;
  /** Runs a routine now, through the same Inngest flow the schedule uses. */
  runNow: (routineId: string) => Promise<void>;
  /** Routine ids with a run in flight, so the card can say so. */
  runningRoutineIds: string[];
  /** Routine id whose active state is currently changing. */
  togglingId: string | null;
  reload: () => Promise<void>;
};

const RoutinesContext = React.createContext<RoutinesContextValue | null>(null);

/** Turns any failure into one sentence the user can act on. */
function describeError(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data as { message?: string } | undefined;

    if (status === 401) return "Your session expired. Please sign in again.";
    if (status === 404) return "That routine no longer exists.";
    if (error.code === "ERR_NETWORK")
      return "Network error - check your connection and try again.";
    if (data?.message) return data.message;
  }

  return fallback;
}

/**
 * Owns this agent's routines.
 *
 * It sits above the chat so both columns share one list: a routine confirmed
 * in a chat card appears in the Schedule tab on the same render, and pressing
 * Edit there puts the chat into update mode.
 */
export function RoutinesProvider({
  agentId,
  initialRoutines,
  children,
}: {
  agentId: string;
  initialRoutines: RoutineRecord[];
  children: React.ReactNode;
}) {
  const [routines, setRoutines] =
    React.useState<RoutineRecord[]>(initialRoutines);
  const [editing, setEditing] = React.useState<RoutineRecord | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [runningRoutineIds, setRunningRoutineIds] = React.useState<string[]>(
    []
  );

  // Stops any poll still in flight if the user leaves the page.
  const unmountedRef = React.useRef(false);
  React.useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // Always points at the latest server-rendered list.
  const initialRef = React.useRef(initialRoutines);
  initialRef.current = initialRoutines;

  // Reset only when the agent changes, so a router.refresh() cannot discard
  // an edit in progress.
  React.useEffect(() => {
    setRoutines(initialRef.current);
    setEditing(null);
  }, [agentId]);

  const reload = React.useCallback(async () => {
    setIsLoading(true);

    try {
      const { data } = await axios.get<{ routines: RoutineRecord[] }>(
        "/api/agent/routine",
        { params: { agentId } }
      );

      setRoutines(data.routines ?? []);
    } catch (error) {
      console.error("Failed to load routines:", error);
    } finally {
      setIsLoading(false);
    }
  }, [agentId]);

  const startEditing = React.useCallback((routine: RoutineRecord) => {
    setEditing(routine);
  }, []);

  const cancelEditing = React.useCallback(() => setEditing(null), []);

  const saveDraft = React.useCallback(
    async (draft: RoutineDraft, options?: { asUpdate?: boolean }) => {
      // Only the card that started the edit updates the existing routine.
      // Any other card in the history still creates a new one, so the button
      // can never do something other than what it says.
      const target = options?.asUpdate ? editing : null;

      try {
        if (target) {
          const { data } = await axios.put<{ routine: RoutineRecord }>(
            `/api/agent/routine/${target.id}`,
            { routine: draft }
          );

          setRoutines((current) =>
            current.map((routine) =>
              routine.id === target.id ? data.routine : routine
            )
          );
          setEditing(null);

          toast.add({
            title: "Routine updated",
            description: `${data.routine.name} has been updated.`,
            type: "success",
          });

          return "updated" as const;
        }

        const { data } = await axios.post<{ routine: RoutineRecord }>(
          "/api/agent/routine",
          { agentId, routine: draft }
        );

        setRoutines((current) => [data.routine, ...current]);

        toast.add({
          title: "Routine created",
          description: `${data.routine.name} is now in the Schedule tab.`,
          type: "success",
        });

        return "created" as const;
      } catch (error) {
        const message = describeError(
          error,
          target
            ? "Could not update the routine. Please try again."
            : "Could not create the routine. Please try again."
        );

        console.error("Failed to save routine:", error);
        toast.add({
          title: target ? "Could not update routine" : "Could not create routine",
          description: message,
          type: "error",
        });

        return null;
      }
    },
    [agentId, editing]
  );

  const removeRoutine = React.useCallback(
    async (routineId: string) => {
      if (deletingId) return;

      setDeletingId(routineId);

      // Optimistic: put the row back if the request fails.
      const previous = routines;
      setRoutines((current) =>
        current.filter((routine) => routine.id !== routineId)
      );
      setEditing((current) => (current?.id === routineId ? null : current));

      try {
        await axios.delete(`/api/agent/routine/${routineId}`);

        toast.add({ title: "Routine deleted", type: "success" });
      } catch (error) {
        const status = axios.isAxiosError(error)
          ? error.response?.status
          : undefined;

        // A missing routine is already gone - leave it out of the list.
        if (status !== 404) setRoutines(previous);

        console.error("Failed to delete routine:", error);
        toast.add({
          title: "Could not delete routine",
          description: describeError(
            error,
            "Could not delete the routine. Please try again."
          ),
          type: "error",
        });
      } finally {
        setDeletingId(null);
      }
    },
    [deletingId, routines]
  );

  const setRoutineActive = React.useCallback(
    async (routineId: string, isActive: boolean) => {
      if (togglingId) return;

      setTogglingId(routineId);

      try {
        const { data } = await axios.patch<{ routine: RoutineRecord }>(
          `/api/agent/routine/${routineId}`,
          { isActive }
        );

        setRoutines((current) =>
          current.map((routine) =>
            routine.id === routineId ? data.routine : routine
          )
        );

        toast.add({
          title: isActive ? "Routine activated" : "Routine deactivated",
          description: isActive
            ? `${data.routine.name} will run on its schedule again.`
            : `${data.routine.name} will not run until you activate it.`,
          type: "success",
        });
      } catch (error) {
        console.error("Failed to change the routine's active state:", error);

        toast.add({
          title: isActive
            ? "Could not activate routine"
            : "Could not deactivate routine",
          description: describeError(
            error,
            "Could not update the routine. Please try again."
          ),
          type: "error",
        });
      } finally {
        setTogglingId(null);
      }
    },
    [togglingId]
  );

  /**
   * Watches a run until it reaches a final state.
   *
   * The work happens in an Inngest function, so there is nothing to await -
   * the run's own row is the only source of truth about its progress.
   */
  const pollRun = React.useCallback(async (runId: string) => {
    const INTERVAL_MS = 3000;
    const ATTEMPTS = 100; // ~5 minutes

    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
      if (unmountedRef.current) return null;

      try {
        const { data } = await axios.get<{ run: RoutineRunRecord }>(
          `/api/agent/runs/${runId}`
        );

        if (data.run.status === "completed" || data.run.status === "failed") {
          return data.run;
        }
      } catch {
        // A failed poll is not fatal - try again on the next tick.
      }
    }

    return null;
  }, []);

  const runNow = React.useCallback(
    async (routineId: string) => {
      // The server refuses a second run too; this keeps the click from even
      // being sent while one is already in flight in this tab.
      if (runningRoutineIds.includes(routineId)) return;

      setRunningRoutineIds((current) => [...current, routineId]);

      try {
        const { data } = await axios.post<{
          runId: string;
          routineName: string;
        }>(`/api/agent/routine/${routineId}/run`);

        toast.add({
          title: `${data.routineName} started`,
          description: "It is running now. You will be told when it finishes.",
          type: "success",
        });

        const finished = await pollRun(data.runId);
        if (unmountedRef.current) return;

        if (!finished) {
          toast.add({
            title: "Still running",
            description: `${data.routineName} is taking longer than expected. Check Routine Execution History.`,
            type: "warning",
          });
          return;
        }

        if (finished.status === "completed") {
          toast.add({
            title: `${data.routineName} finished`,
            description:
              finished.output?.slice(0, 160) || "The run completed.",
            type: "success",
          });
        } else {
          toast.add({
            title: `${data.routineName} failed`,
            description: finished.error ?? "The run did not complete.",
            type: "error",
          });
        }

        // Pull the routine's new lastRunAt / lastRunStatus into the list.
        await reload();
      } catch (error) {
        console.error("Failed to run the routine:", error);

        toast.add({
          title: "Could not start the routine",
          description: describeError(
            error,
            "Could not start the routine. Please try again."
          ),
          type: "error",
        });
      } finally {
        if (!unmountedRef.current) {
          setRunningRoutineIds((current) =>
            current.filter((id) => id !== routineId)
          );
        }
      }
    },
    [pollRun, reload, runningRoutineIds]
  );

  const value = React.useMemo<RoutinesContextValue>(
    () => ({
      routines,
      isLoading,
      editing,
      startEditing,
      cancelEditing,
      saveDraft,
      removeRoutine,
      deletingId,
      setRoutineActive,
      togglingId,
      runNow,
      runningRoutineIds,
      reload,
    }),
    [
      routines,
      isLoading,
      editing,
      startEditing,
      cancelEditing,
      saveDraft,
      removeRoutine,
      deletingId,
      setRoutineActive,
      togglingId,
      runNow,
      runningRoutineIds,
      reload,
    ]
  );

  return (
    <RoutinesContext.Provider value={value}>
      {children}
    </RoutinesContext.Provider>
  );
}

export function useRoutines() {
  const context = React.useContext(RoutinesContext);

  if (!context) {
    throw new Error("useRoutines must be used inside <RoutinesProvider>");
  }

  return context;
}
