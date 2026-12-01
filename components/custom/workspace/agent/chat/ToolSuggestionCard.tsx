"use client";

import * as React from "react";
import axios from "axios";
import { Check, Loader2, Plug, Unplug } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";

export type ToolCard = {
  slug: string;
  name: string;
  reason: string;
  isConnected: boolean;
};

/** How long to keep checking after the OAuth window opens. */
const POLL_INTERVAL_MS = 3000;
const POLL_ATTEMPTS = 40; // ~2 minutes

/**
 * One tool the agent needs, with a Connect button that starts Composio's
 * OAuth flow in a new window and then polls until the connection appears.
 */
export function ToolSuggestionCard({
  tool,
  agentId,
  onConnected,
  onDisconnected,
}: {
  tool: ToolCard;
  /** Scopes the connection to this agent's allowlist. */
  agentId?: string;
  /** Called once the backend reports this toolkit as connected. */
  onConnected?: (slug: string) => void;
  /** Called once the toolkit has been disconnected. */
  onDisconnected?: (slug: string) => void;
}) {
  const [isConnecting, setIsConnecting] = React.useState(false);
  const [isDisconnecting, setIsDisconnecting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Stop polling if the card unmounts mid-flow.
  const cancelledRef = React.useRef(false);
  React.useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const pollUntilConnected = React.useCallback(async () => {
    for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      if (cancelledRef.current) return false;

      try {
        const { data } = await axios.get<{ connectedTools: string[] }>(
          "/api/tools/connect",
          { params: { toolkit: tool.slug, ...(agentId ? { agentId } : {}) } }
        );

        if (data.connectedTools?.includes(tool.slug)) return true;
      } catch {
        // A failed poll is not fatal - try again on the next tick.
      }
    }

    return false;
  }, [tool.slug, agentId]);

  const handleConnect = async () => {
    if (isConnecting || tool.isConnected) return;

    setIsConnecting(true);
    setError(null);

    try {
      const { data } = await axios.post<{
        redirectUrl: string | null;
        alreadyConnected: boolean;
      }>("/api/tools/connect", { toolkit: tool.slug, agentId });

      if (data.alreadyConnected) {
        onConnected?.(tool.slug);
        return;
      }

      if (!data.redirectUrl) {
        setError("No authorization link was returned.");
        return;
      }

      // Opened before awaiting anything else so the browser still treats it
      // as a user gesture and does not block the popup.
      window.open(data.redirectUrl, "_blank", "noopener,noreferrer");

      const connected = await pollUntilConnected();
      if (cancelledRef.current) return;

      if (connected) {
        onConnected?.(tool.slug);
        toast.add({
          title: `${tool.name} connected`,
          description: "Ask the agent again and it will use it.",
          type: "success",
        });
      } else {
        setError("Still not connected. Finish authorizing, then retry.");
      }
    } catch (err) {
      const data = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string; detail?: string })
        : undefined;

      const message = data?.message ?? "Could not start the connection.";
      setError(message);
      console.error("Failed to connect tool:", data?.detail ?? err);
    } finally {
      if (!cancelledRef.current) setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (isDisconnecting) return;

    setIsDisconnecting(true);
    setError(null);

    try {
      await axios.delete("/api/tools/connect", {
        data: { toolkit: tool.slug },
      });

      onDisconnected?.(tool.slug);
      toast.add({
        title: `${tool.name} disconnected`,
        description: "The agent can no longer use it.",
        type: "success",
      });
    } catch (err) {
      const data = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string })
        : undefined;

      setError(data?.message ?? "Could not disconnect the tool.");
      console.error("Failed to disconnect tool:", err);
    } finally {
      if (!cancelledRef.current) setIsDisconnecting(false);
    }
  };

  return (
    <div className="rounded-lg border px-3 py-2.5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          {tool.isConnected ? (
            <Check className="size-3.5" />
          ) : (
            <Plug className="size-3.5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium">{tool.name}</p>
            <Badge variant={tool.isConnected ? "secondary" : "outline"}>
              {tool.isConnected ? "Connected" : "Not connected"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{tool.reason}</p>
        </div>

        {tool.isConnected ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isDisconnecting}
            onClick={handleDisconnect}
          >
            {isDisconnecting ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Unplug />
            )}
            {isDisconnecting ? "Removing..." : "Disconnect"}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isConnecting}
            onClick={handleConnect}
          >
            {isConnecting ? <Loader2 className="animate-spin" /> : null}
            {isConnecting ? "Waiting..." : "Connect"}
          </Button>
        )}
      </div>

      {error ? (
        <p className="mt-2 text-xs text-destructive">{error}</p>
      ) : null}
    </div>
  );
}

export default ToolSuggestionCard;
