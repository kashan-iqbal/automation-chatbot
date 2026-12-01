"use client";

import {
  Calendar,
  Clock,
  ListChecks,
  Loader2,
  PencilLine,
  Repeat,
  Sparkles,
  Target,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ToolSuggestionCard,
  type ToolCard,
} from "@/components/custom/workspace/agent/chat/ToolSuggestionCard";
import type { RoutineDraft } from "@/lib/openai/agent-responce-schema";
import {
  describeFrequency,
  formatStartDate,
  missingRoutineFields,
} from "@/lib/routine";

export type RoutineCardProps = {
  routine: RoutineDraft;
  toolCards: ToolCard[];
  allConnected: boolean;
  isSaving?: boolean;
  isSaved?: boolean;
  /** True while an existing routine is being edited - the button updates it. */
  isEditing?: boolean;
  onCreateRoutine: () => void;
  agentId?: string;
  onToolConnected?: (slug: string) => void;
  onToolDisconnected?: (slug: string) => void;
};

/** One schedule row, showing "Not set" until the agent has the value. */
function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Calendar;
  label: string;
  value: string | null;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <span className={value ? "ml-auto" : "ml-auto text-destructive"}>
        {value ?? "Not set"}
      </span>
    </div>
  );
}

/**
 * The confirmation card shown before a routine is saved.
 *
 * The button stays disabled until the agent has every required field and all
 * the routine's tools are connected, so a half-collected draft can never be
 * written to the database.
 */
export function RoutineCard({
  routine,
  toolCards,
  allConnected,
  isSaving = false,
  isSaved = false,
  isEditing = false,
  onCreateRoutine,
  agentId,
  onToolConnected,
  onToolDisconnected,
}: RoutineCardProps) {
  const { schedule } = routine;

  const missing = missingRoutineFields(routine);
  const isComplete = missing.length === 0;
  const canSave = isComplete && allConnected && !isSaving && !isSaved;


  const label = isSaved
    ? isEditing
      ? "Routine updated"
      : "Routine created"
    : isSaving
      ? isEditing
        ? "Updating..."
        : "Creating..."
      : isEditing
        ? "Update Routine"
        : "Create Routine";

  return (
    <Card className="w-full">
      <CardHeader>
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          {isEditing ? (
            <PencilLine className="size-3.5" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          {isEditing ? "Updated routine" : "Suggested routine"}
        </p>
        <CardTitle className="text-base">
          {routine.name || "Untitled routine"}
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Goal */}
        <div className="flex gap-2.5">
          <Target className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-sm font-medium">Goal</p>
            <p className="text-sm text-muted-foreground">
              {routine.goal || "Not set"}
            </p>
          </div>
        </div>

        {/* Instructions */}
        <div className="flex gap-2.5">
          <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-sm font-medium">Instructions</p>
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">
              {routine.instructions || "Not set"}
            </p>
          </div>
        </div>

        {/* Schedule */}
        <div className="space-y-2 rounded-lg border p-3">
          <DetailRow
            icon={Calendar}
            label="Date"
            value={
              missing.includes("date") ? null : formatStartDate(schedule)
            }
          />
          <DetailRow
            icon={Clock}
            label="Time"
            value={
              missing.includes("time")
                ? null
                : `${schedule.time} (${schedule.timezone})`
            }
          />
          <DetailRow
            icon={Repeat}
            label="Frequency"
            value={
              missing.includes("frequency")
                ? null
                : describeFrequency(schedule)
            }
          />
        </div>

        {/* Required tools */}
        {toolCards.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">Required tools</p>
            <p className="text-xs text-muted-foreground">
              Suggested from the routine requirements
            </p>
            {toolCards.map((tool) => (
              <ToolSuggestionCard
                key={tool.slug}
                tool={tool}
                agentId={agentId}
                onConnected={onToolConnected}
                onDisconnected={onToolDisconnected}
              />
            ))}
          </div>
        ) : null}

        {/* Save */}
        <Button
          type="button"
          className="w-full"
          disabled={!canSave}
          onClick={onCreateRoutine}
        >
          {isSaving ? <Loader2 className="animate-spin" /> : null}
          {label}
        </Button>

        {isSaved ? null : !isComplete ? (
          <p className="text-center text-xs text-muted-foreground">
            Please complete all details
          </p>
        ) : !allConnected ? (
          <p className="text-center text-xs text-muted-foreground">
            Connect all required tools to {isEditing ? "update" : "create"} this
            routine.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default RoutineCard;
