"use client";

import { Loader2, Monitor, Pause, PowerOff, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAgent } from "@/components/custom/workspace/agent/AgentProvider";
import { useVm } from "@/components/custom/workspace/agent/VmProvider";

/**
 * The desktop, fullscreen over the app.
 *
 * Rendered in place rather than on its own route: the chat, the config panel
 * and any work in progress stay mounted underneath, so closing this returns
 * the user exactly where they were.
 */
export function VmDesktopOverlay() {
  const { isOpen, streamUrl, state, isBusy, close, pause, end } = useVm();
  const { agent } = useAgent();

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${agent.name} VM desktop`}
      className="fixed inset-0 z-50 flex flex-col bg-background"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Monitor className="size-4 shrink-0 text-muted-foreground" />
          <p className="truncate text-sm font-medium">
            {agent.name} — VM Desktop
          </p>
          <Badge variant={state === "running" ? "default" : "outline"}>
            {state === "running" ? "Connected" : "Disconnected"}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => {
              close();
              void pause();
            }}
          >
            {isBusy ? <Loader2 className="animate-spin" /> : <Pause />}
            Pause
          </Button>

          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isBusy}
            onClick={() => void end()}
          >
            <PowerOff />
            End session
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close the VM desktop"
            onClick={close}
          >
            <X />
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 bg-muted">
        {streamUrl ? (
          <iframe
            src={streamUrl}
            title={`${agent.name} VM desktop`}
            className="size-full border-0"
            allow="clipboard-read; clipboard-write"
            sandbox="allow-scripts allow-same-origin allow-forms allow-clipboard-read allow-clipboard-write"
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Connecting to the desktop...
            </p>
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t px-4 py-1.5">
        <p className="text-xs text-muted-foreground">
          Esc closes this and leaves the desktop running. Pausing keeps
          everything open — including sites you are signed in to — and
          resuming puts it back as it was.
        </p>
      </footer>
    </div>
  );
}

export default VmDesktopOverlay;
