"use client";

import { CalendarPlus, CalendarX2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useChat } from "@/components/custom/workspace/agent/chat/ChatProvider";
import { useRoutines } from "@/components/custom/workspace/agent/RoutinesProvider";
import { RoutineListItem } from "@/components/custom/workspace/agent/config/RoutineListItem";

/** Starter text for the composer, so a new routine begins the same way. */
const NEW_ROUTINE_PROMPT = "I want to create a new routine that ";

/** A complete, sendable prompt, so the empty state shows what "on a schedule" means. */
const EXAMPLE_ROUTINE =
  "Every weekday at 9am, summarise my unread emails and send me the summary.";

/**
 * Every routine saved for this agent.
 *
 * Routines are created by confirming a card in the chat, so there is no form
 * here - this is the list, plus the per-routine Edit and Delete actions.
 */
export function ScheduleTab() {
  const { routines } = useRoutines();
  const { setInput, focusComposer } = useChat();

  const startNewRoutine = () => {
    setInput(NEW_ROUTINE_PROMPT);
    focusComposer();
  };

  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-center justify-between gap-2 pb-1">
        <p className="text-xs text-muted-foreground">
          {routines.length === 0
            ? "Routines you create in the chat appear here."
            : `${routines.length} routine${routines.length === 1 ? "" : "s"}`}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={startNewRoutine}
        >
          <CalendarPlus />
          New Routine
        </Button>
      </div>

      {routines.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed px-3 py-8 text-center">
          <CalendarX2 className="size-5 text-muted-foreground" />
          <p className="text-sm font-medium">No routines yet</p>
          <p className="text-xs text-muted-foreground">
            Ask the agent for anything on a schedule, then confirm the card it
            builds. For example:
          </p>
          <button
            type="button"
            onClick={() => {
              setInput(EXAMPLE_ROUTINE);
              focusComposer();
            }}
            className="mt-1 rounded-md border border-dashed px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:border-primary hover:text-foreground"
          >
            &quot;{EXAMPLE_ROUTINE}&quot;
          </button>
        </div>
      ) : (
        routines.map((routine) => (
          <RoutineListItem key={routine.id} routine={routine} />
        ))
      )}
    </div>
  );
}
