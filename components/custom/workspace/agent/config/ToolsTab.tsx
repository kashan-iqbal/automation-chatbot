"use client";

import * as React from "react";
import axios from "axios";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgent } from "@/components/custom/workspace/agent/AgentProvider";
import { ToolSuggestionCard } from "@/components/custom/workspace/agent/chat/ToolSuggestionCard";

type CatalogEntry = {
  slug: string;
  name: string;
  description: string;
  category: string;
};

/**
 * The real tool catalog with live connection status.
 *
 * This is the one place a *connected* tool is always reachable - in chat a
 * card only appears when the agent happens to mention it, so there would be
 * nowhere to press Disconnect.
 */
export function ToolsTab() {
  const { agent } = useAgent();

  const [catalog, setCatalog] = React.useState<CatalogEntry[]>([]);
  const [connected, setConnected] = React.useState<string[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError(null);

    try {
      const { data } = await axios.get<{
        connectedTools: string[];
        catalog: CatalogEntry[];
      }>("/api/tools/connect", { signal });

      setCatalog(data.catalog ?? []);
      setConnected(data.connectedTools ?? []);
    } catch (err) {
      if (axios.isCancel(err)) return;
      console.error("Failed to load tools:", err);
      setError("Could not load your tools.");
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (isLoading) {
    return (
      <div className="space-y-2 pt-2">
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
            <Skeleton className="size-7 shrink-0 rounded-md" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-2 pt-2">
        <p className="text-xs text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-2">
      <p className="pb-1 text-xs text-muted-foreground">
        Connect the apps this agent is allowed to use. Each connected app adds
        its tools to every message, so keep it to what the agent needs.
      </p>

      {catalog.map((tool) => (
        <ToolSuggestionCard
          key={tool.slug}
          agentId={agent.id}
          tool={{
            slug: tool.slug,
            name: tool.name,
            reason: tool.description,
            isConnected: connected.includes(tool.slug),
          }}
          onConnected={(slug) =>
            setConnected((current) =>
              current.includes(slug) ? current : [...current, slug]
            )
          }
          onDisconnected={(slug) =>
            setConnected((current) => current.filter((item) => item !== slug))
          }
        />
      ))}

      {catalog.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No tools in the catalog yet.
        </p>
      ) : null}
    </div>
  );
}
