"use client";

import * as React from "react";
import axios from "axios";
import {
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Clock,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgent } from "@/components/custom/workspace/agent/AgentProvider";
import { useChat } from "@/components/custom/workspace/agent/chat/ChatProvider";
import {
  formatDuration,
  type RoutineRunRecord,
} from "@/lib/routine";

const STATUS = {
  completed: { label: "Success", icon: CheckCircle2, tone: "text-emerald-600" },
  failed: { label: "Failed", icon: XCircle, tone: "text-destructive" },
  running: { label: "Running", icon: Loader2, tone: "text-muted-foreground" },
  queued: { label: "Queued", icon: CircleDashed, tone: "text-muted-foreground" },
} as const;

/** One execution, collapsed to its summary until opened. */
function RunRow({ run }: { run: RoutineRunRecord }) {
  const { toolNames } = useChat();
  const [isOpen, setIsOpen] = React.useState(false);

  const status = STATUS[run.status] ?? STATUS.queued;
  const StatusIcon = status.icon;

  // Formatted after mount so the server and client markup cannot disagree
  // about the viewer's locale and timezone.
  const [when, setWhen] = React.useState<string | null>(null);
  React.useEffect(() => {
    const at = run.finishedAt ?? run.startedAt ?? run.scheduledFor;
    setWhen(
      new Date(at).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    );
  }, [run.finishedAt, run.startedAt, run.scheduledFor]);

  const duration = formatDuration(run.startedAt, run.finishedAt);
  const summary = run.error ?? run.output ?? "No output was recorded.";
  const hasDetail = Boolean(run.logs?.length || run.toolCalls?.length);

  return (
    <div className="rounded-lg border px-3 py-2.5">
      <div className="flex items-start gap-3">
        <StatusIcon
          className={`mt-0.5 size-4 shrink-0 ${status.tone} ${
            run.status === "running" ? "animate-spin" : ""
          }`}
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium">{run.routineName}</p>
            <Badge
              variant={run.status === "failed" ? "destructive" : "secondary"}
            >
              {status.label}
            </Badge>
          </div>

          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3" />
            {when ?? " "}
            {duration ? ` · took ${duration}` : ""}
            {run.attempt > 1 ? ` · attempt ${run.attempt}` : ""}
          </p>

          <p
            data-failed={run.status === "failed"}
            data-open={isOpen}
            className="mt-1.5 text-xs whitespace-pre-wrap text-muted-foreground data-[failed=true]:text-destructive data-[open=false]:line-clamp-3"
          >
            {summary}
          </p>

          {run.toolCalls?.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {run.toolCalls.map((tool) => (
                <Badge key={tool} variant="outline" className="text-[10px]">
                  {toolNames[tool.split("_")[0]?.toLowerCase() ?? ""] ?? tool}
                </Badge>
              ))}
            </div>
          ) : null}

          {isOpen && run.logs?.length > 0 ? (
            <ul className="mt-2 space-y-1 border-t pt-2">
              {run.logs.map((entry, index) => (
                <li
                  key={`${entry.at}-${index}`}
                  className="text-[11px] text-muted-foreground"
                >
                  <span className="font-medium">{entry.step}</span>
                  {entry.detail ? ` — ${entry.detail}` : ""}
                </li>
              ))}
            </ul>
          ) : null}

          {hasDetail || summary.length > 140 ? (
            <Button
              variant="ghost"
              size="xs"
              className="mt-1 -ml-2"
              onClick={() => setIsOpen((current) => !current)}
            >
              <ChevronDown
                className={isOpen ? "rotate-180 transition-transform" : "transition-transform"}
              />
              {isOpen ? "Less" : "Details"}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Every recorded execution of this agent's routines.
 *
 * Routines run unattended, so this is the only place their work is visible:
 * what ran, when it finished, what it did, and why it failed.
 */
export function HistoryTab() {
  const { agent } = useAgent();

  const [runs, setRuns] = React.useState<RoutineRunRecord[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setError(null);

      try {
        const { data } = await axios.get<{ runs: RoutineRunRecord[] }>(
          "/api/agent/runs",
          { params: { agentId: agent.id }, signal }
        );

        setRuns(data.runs ?? []);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;

        const data = axios.isAxiosError(err)
          ? (err.response?.data as { message?: string } | undefined)
          : undefined;

        console.error("Failed to load execution history:", err);
        setError(data?.message ?? "Could not load the execution history.");
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [agent.id]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (isLoading) {
    return (
      <div className="space-y-2 pt-2">
        {[0, 1, 2].map((index) => (
          <div key={index} className="rounded-lg border px-3 py-2.5">
            <div className="flex gap-3">
              <Skeleton className="size-4 shrink-0 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-center justify-between gap-2 pb-1">
        <p className="text-xs text-muted-foreground">
          {runs.length === 0
            ? "Each routine run is recorded here."
            : `${runs.length} execution${runs.length === 1 ? "" : "s"}`}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
        >
          <RefreshCw />
          Refresh
        </Button>
      </div>

      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : runs.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed px-3 py-8 text-center">
          <Clock className="size-5 text-muted-foreground" />
          <p className="text-sm font-medium">No executions yet</p>
          <p className="text-xs text-muted-foreground">
            Runs appear here once a routine fires on its schedule.
          </p>
        </div>
      ) : (
        runs.map((run) => <RunRow key={run.id} run={run} />)
      )}
    </div>
  );
}
