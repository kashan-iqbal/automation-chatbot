import { Trash2, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AGENT_ACTIONS } from "@/components/custom/workspace/agent/placeholder-data";

/** General agent actions plus the danger zone. UI only. */
export function SettingsTab() {
  return (
    <div className="space-y-2 pt-2">
      {AGENT_ACTIONS.map((action) => (
        <div
          key={action.title}
          className="flex items-center gap-3 rounded-lg border px-3 py-2.5"
        >
          <action.icon className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{action.title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {action.hint}
            </p>
          </div>
        </div>
      ))}

      <div className="mt-4 space-y-3 rounded-lg border border-destructive/30 p-3">
        <div className="flex items-center gap-2 text-destructive">
          <TriangleAlert className="size-4" />
          <p className="text-sm font-medium">Danger Zone</p>
        </div>
        <p className="text-xs text-muted-foreground">
          Deleting an agent removes its configuration and history. This cannot
          be undone.
        </p>
        <Button type="button" variant="destructive" size="sm">
          <Trash2 />
          Delete Agent
        </Button>
      </div>
    </div>
  );
}
