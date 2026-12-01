"use client";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAgent } from "@/components/custom/workspace/agent/AgentProvider";
import { PLACEHOLDER_INSTRUCTIONS } from "@/components/custom/workspace/agent/placeholder-data";
import { VmDesktopCard } from "@/components/custom/workspace/agent/vm/VmDesktopCard";
import { MAX_DESCRIPTION } from "@/lib/agent";

/** Description is stored in the database; instructions are still placeholder. */
export function GeneralTab() {
  const { draft, setDraft, fieldError } = useAgent();

  const descriptionError =
    fieldError?.field === "description" ? fieldError.message : null;

  return (
    <div className="space-y-4 pt-2">
      {/* Sits above the description, as the panel is read top to bottom. */}
      <VmDesktopCard />

      <div className="space-y-2">
        <Label htmlFor="agent-description">Agent Description</Label>
        <Textarea
          id="agent-description"
          value={draft.description}
          onChange={(event) => setDraft({ description: event.target.value })}
          placeholder="Describe what this agent will help you with..."
          // Shorter than before so the VM desktop and both fields fit the
          // panel without it becoming a scrolling column.
          rows={2}
          maxLength={MAX_DESCRIPTION}
          aria-invalid={Boolean(descriptionError)}
        />
        {descriptionError ? (
          <p className="text-sm text-destructive">{descriptionError}</p>
        ) : (
          <p className="text-right text-xs text-muted-foreground">
            {draft.description.trim().length}/{MAX_DESCRIPTION}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="agent-instructions">Agent Instructions</Label>
        <Textarea
          id="agent-instructions"
          defaultValue={PLACEHOLDER_INSTRUCTIONS}
          rows={5}
          className="min-h-28"
        />
        <p className="text-xs text-muted-foreground">
          Instructions are sent with every run.
        </p>
      </div>
    </div>
  );
}
