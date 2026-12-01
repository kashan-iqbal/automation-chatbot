"use client";

import { Loader2, Save, Shuffle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAgent } from "@/components/custom/workspace/agent/AgentProvider";
import { AgentAvatar } from "@/components/custom/workspace/agent/AgentAvatar";
import { GeneralTab } from "@/components/custom/workspace/agent/config/GeneralTab";
import { HistoryTab } from "@/components/custom/workspace/agent/config/HistoryTab";
import { ScheduleTab } from "@/components/custom/workspace/agent/config/ScheduleTab";
import { SettingsTab } from "@/components/custom/workspace/agent/config/SettingsTab";
import { ToolsTab } from "@/components/custom/workspace/agent/config/ToolsTab";
import { CONFIG_TABS } from "@/components/custom/workspace/agent/placeholder-data";
import { MAX_NAME } from "@/lib/agent";

/** Right column: identity fields plus the icon-only tab bar. */
export function AgentConfigPanel() {
  const { draft, setDraft, isDirty, isSaving, fieldError, save } = useAgent();

  const nameError = fieldError?.field === "name" ? fieldError.message : null;

  return (
    <aside className="hidden w-104 shrink-0 flex-col border-l bg-sidebar lg:flex">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-sm font-semibold">Agent Configuration</h2>
        <Button
          type="button"
          size="sm"
          onClick={() => void save()}
          disabled={!isDirty || isSaving}
        >
          {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
          {isSaving ? "Saving..." : "Save"}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Identity */}
        <div className="flex flex-col items-center gap-3 px-5 py-6">
          <AgentAvatar
            src={draft.agentImage}
            className="size-20"
            iconClassName="size-8"
          />

          <Button type="button" variant="outline" size="sm">
            <Shuffle />
            Shuffle Avatar
          </Button>

          <div className="w-full space-y-2 pt-2">
            <Label htmlFor="config-agent-name">Agent Name</Label>
            <Input
              id="config-agent-name"
              value={draft.name}
              onChange={(event) => setDraft({ name: event.target.value })}
              maxLength={MAX_NAME}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? "config-agent-name-error" : undefined}
              className="h-9"
            />
            {nameError ? (
              <p
                id="config-agent-name-error"
                className="text-sm text-destructive"
              >
                {nameError}
              </p>
            ) : null}
          </div>
        </div>

        <Separator />

        {/* Tabs */}
        <Tabs defaultValue="general" className="px-5 py-4">
          <TabsList className="w-full">
            {CONFIG_TABS.map((tab) => (
              <Tooltip key={tab.value}>
                <TooltipTrigger
                  render={
                    <TabsTrigger value={tab.value} aria-label={tab.label}>
                      <tab.icon />
                    </TabsTrigger>
                  }
                />
                <TooltipContent>{tab.label}</TooltipContent>
              </Tooltip>
            ))}
          </TabsList>

          <TabsContent value="general">
            <GeneralTab />
          </TabsContent>

          <TabsContent value="tools">
            <ToolsTab />
          </TabsContent>

          <TabsContent value="schedule">
            <ScheduleTab />
          </TabsContent>

          <TabsContent value="history">
            <HistoryTab />
          </TabsContent>

          <TabsContent value="settings">
            <SettingsTab />
          </TabsContent>
        </Tabs>
      </div>
    </aside>
  );
}
