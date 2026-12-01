"use client";

import {
  Loader2,
  Maximize2,
  Monitor,
  Pause,
  Play,
  SquareArrowOutUpRight,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useVm } from "@/components/custom/workspace/agent/VmProvider";

/**
 * The agent's desktop, shown in the config panel above its instructions.
 *
 * A live preview when the VM is running, and the controls to open, pause or
 * resume it. The preview is inert - pointer events are blocked and the Open
 * button sits over it, so a stray click in a thumbnail cannot type into the
 * real desktop.
 */
export function VmDesktopCard() {
  const {
    configured,
    state,
    streamUrl,
    isBusy,
    isLoading,
    error,
    isAgentDriving,
    idleSecondsLeft,
    open,
    start,
    pause,
  } = useVm();

  if (!configured) {
    return (
      <div className="space-y-1.5 rounded-lg border border-dashed px-3 py-3">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Monitor className="size-3.5" />
          VM Desktop
        </p>
        <p className="text-xs text-muted-foreground">
          Not configured yet. Add <code>E2B_API_KEY</code> to your environment
          to give this agent its own desktop.
        </p>
      </div>
    );
  }

  const isRunning = state === "running" && Boolean(streamUrl);

  return (
    <div className="space-y-2 rounded-lg border px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Monitor className="size-3.5" />
          VM Desktop
        </p>

        {isLoading ? (
          <Skeleton className="h-5 w-16 rounded-full" />
        ) : (
          <Badge variant={isRunning ? "default" : "outline"}>
            {isAgentDriving
              ? "Live"
              : isBusy
                ? "Working..."
                : isRunning
                  ? "Ready"
                  : state === "paused"
                    ? "Paused"
                    : "Off"}
          </Badge>
        )}
      </div>

      {/* Preview */}
      <div className="relative aspect-video w-full overflow-hidden rounded-md border bg-muted">
        {isLoading ? (
          <Skeleton className="size-full" />
        ) : isRunning ? (
          <>
            {/* Inert on purpose - interaction happens fullscreen. */}
            <iframe
              src={streamUrl ?? ""}
              title="VM desktop preview"
              className="pointer-events-none size-full border-0"
              sandbox="allow-scripts allow-same-origin"
            />
            {/*
              While the agent is working the preview is the whole point, so
              the dimming layer and its button get out of the way - only a
              small marker stays, and clicking anywhere still opens it.
            */}
            {isAgentDriving ? (
              <button
                type="button"
                onClick={() => void open()}
                aria-label="Open the VM desktop"
                className="absolute inset-0 flex items-start justify-end p-1.5"
              >
                <span className="flex items-center gap-1 rounded-full bg-background/85 px-2 py-0.5 text-[10px] font-medium">
                  <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Agent is working
                </span>
              </button>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-background/40">
                <Button type="button" size="sm" onClick={() => void open()}>
                  <SquareArrowOutUpRight />
                  Open VM Desktop
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 text-center">
            {isBusy || isAgentDriving ? (
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            ) : (
              <Monitor className="size-6 text-muted-foreground" />
            )}
            <p className="px-3 text-xs text-muted-foreground">
              {isAgentDriving || isBusy
                ? // A cold sandbox takes ten to twenty seconds, and saying
                  // "Off" through all of it reads as broken.
                  "Starting the desktop for the agent. This takes a few seconds."
                : state === "paused"
                  ? "Paused. Resuming puts everything back exactly as you left it."
                  : "No desktop yet. Starting one gives this agent its own computer."}
            </p>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-1.5">
        {isRunning ? (
          <>
            <Button
              type="button"
              size="sm"
              className="flex-1"
              disabled={isBusy}
              onClick={() => void open()}
            >
              <Maximize2 />
              Open
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void pause()}
            >
              {isBusy ? <Loader2 className="animate-spin" /> : <Pause />}
              Pause
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            className="flex-1"
            disabled={isBusy || isLoading}
            onClick={() => void open()}
          >
            {isBusy ? <Loader2 className="animate-spin" /> : <Play />}
            {isBusy
              ? state === "paused"
                ? "Resuming..."
                : "Starting..."
              : state === "paused"
                ? "Resume desktop"
                : "Start desktop"}
          </Button>
        )}
      </div>

      {idleSecondsLeft !== null && idleSecondsLeft <= 60 ? (
        <p className="text-xs text-muted-foreground">
          Pausing in {idleSecondsLeft}s while unused.
        </p>
      ) : null}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export default VmDesktopCard;
