"use client";

import * as React from "react";
import {
  CalendarClock,
  CirclePause,
  CirclePlay,
  Loader2,
  MoreVertical,
  Pencil,
  Play,
  Trash2,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useChat } from "@/components/custom/workspace/agent/chat/ChatProvider";
import { useRoutines } from "@/components/custom/workspace/agent/RoutinesProvider";
import {
  describeFrequency,
  describeNextRun,
  routineEditPrompt,
  type RoutineRecord,
} from "@/lib/routine";

/**
 * One saved routine, with the three-dot menu that edits or deletes it.
 *
 * Editing does not open a form: the routine is sent back into the chat so the
 * agent can ask what should change, which is where every other routine field
 * was decided too.
 */
export function RoutineListItem({ routine }: { routine: RoutineRecord }) {
  const {
    startEditing,
    removeRoutine,
    deletingId,
    editing,
    setRoutineActive,
    togglingId,
    runNow,
    runningRoutineIds,
  } = useRoutines();
  const { send, isSending, toolNames } = useChat();

  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [confirmPauseOpen, setConfirmPauseOpen] = React.useState(false);
  const [confirmRunOpen, setConfirmRunOpen] = React.useState(false);

  // Filled in after mount, so the viewer's locale and clock decide the text
  // and the server and client markup cannot disagree.
  const [nextRun, setNextRun] = React.useState<string | null>(null);
  React.useEffect(() => {
    setNextRun(describeNextRun(routine.schedule));
  }, [routine.schedule]);

  const [lastRun, setLastRun] = React.useState<string | null>(null);
  React.useEffect(() => {
    setLastRun(
      routine.lastRunAt
        ? new Date(routine.lastRunAt).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })
        : null
    );
  }, [routine.lastRunAt]);

  const isDeleting = deletingId === routine.id;
  const isToggling = togglingId === routine.id;
  const isRunning = runningRoutineIds.includes(routine.id);
  const isBeingEdited = editing?.id === routine.id;

  const handleEdit = () => {
    startEditing(routine);
    void send(routineEditPrompt(routine));
  };

  return (
    <div
      data-editing={isBeingEdited}
      data-inactive={!routine.isActive}
      className="rounded-lg border px-3 py-2.5 data-[editing=true]:border-primary data-[inactive=true]:bg-muted/30"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <CalendarClock className="size-3.5" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium">{routine.name}</p>
            <Badge
              variant={
                isRunning
                  ? "default"
                  : routine.isActive
                    ? "secondary"
                    : "outline"
              }
            >
              {isRunning
                ? "Running"
                : routine.isActive
                  ? "Active"
                  : "Deactivated"}
            </Badge>
          </div>

          <p className="truncate text-xs text-muted-foreground">
            {routine.instructions}
          </p>

          <p className="mt-1 text-xs text-muted-foreground">
            {routine.isActive
              ? nextRun
                ? `${nextRun} · `
                : ""
              : "Deactivated · "}
            {describeFrequency(routine.schedule)}
          </p>

          {lastRun ? (
            <p
              data-failed={routine.lastRunStatus === "failed"}
              className="mt-0.5 text-xs text-muted-foreground data-[failed=true]:text-destructive"
            >
              Last run {lastRun} · {routine.lastRunStatus ?? "unknown"}
            </p>
          ) : null}

          {routine.tools.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {routine.tools.map((tool) => (
                <Badge key={tool.slug} variant="outline" className="text-[10px]">
                  {toolNames[tool.slug] ?? tool.slug}
                </Badge>
              ))}
            </div>
          ) : null}

          {isBeingEdited ? (
            <p className="mt-1.5 text-xs text-primary">
              Editing in chat - confirm the card to update it.
            </p>
          ) : null}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Run ${routine.name} now`}
          title="Run now"
          disabled={isRunning || isDeleting || isToggling}
          onClick={() => setConfirmRunOpen(true)}
        >
          {isRunning ? <Loader2 className="animate-spin" /> : <Play />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Options for ${routine.name}`}
                disabled={isDeleting || isToggling || isRunning}
              >
                {isDeleting || isToggling ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <MoreVertical />
                )}
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={handleEdit} disabled={isSending}>
              <Pencil />
              Edit
            </DropdownMenuItem>
            {routine.isActive ? (
              <DropdownMenuItem onClick={() => setConfirmPauseOpen(true)}>
                <CirclePause />
                Deactivate
              </DropdownMenuItem>
            ) : (
              // Resuming is harmless and reversible, so it needs no dialog.
              <DropdownMenuItem
                onClick={() => void setRoutineActive(routine.id, true)}
              >
                <CirclePlay />
                Activate
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <AlertDialog open={confirmRunOpen} onOpenChange={setConfirmRunOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run this routine now?</AlertDialogTitle>
            <AlertDialogDescription>
              {routine.name} will start immediately instead of waiting for its
              schedule, and will really do what its instructions say - send
              messages, write to connected apps, and so on.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmRunOpen(false);
                void runNow(routine.id);
              }}
            >
              Run now
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmPauseOpen} onOpenChange={setConfirmPauseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate this routine?</AlertDialogTitle>
            <AlertDialogDescription>
              {routine.name} will stop running on its schedule. Nothing is
              deleted, and its history stays available - you can activate it
              again whenever you like.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmPauseOpen(false);
                void setRoutineActive(routine.id, false);
              }}
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this routine?</AlertDialogTitle>
            <AlertDialogDescription>
              {routine.name} will be removed. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmOpen(false);
                void removeRoutine(routine.id);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default RoutineListItem;
