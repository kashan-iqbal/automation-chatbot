"use client";

import * as React from "react";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AgentAvatar } from "@/components/custom/workspace/agent/AgentAvatar";

type ChatHeaderProps = {
  name: string;
  avatar: string;
};

/** Agent identity plus the Active / Inactive toggle. */
export function ChatHeader({ name, avatar }: ChatHeaderProps) {
  const [isActive, setIsActive] = React.useState(true);

  return (
    <header className="flex shrink-0 items-center gap-3 border-b px-5 py-3">
      <AgentAvatar src={avatar} className="size-9" />

      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold">{name}</h1>
        <p className="text-xs text-muted-foreground">
          {isActive ? "Active" : "Inactive"}
        </p>
      </div>

      <Label
        htmlFor="agent-active"
        className="gap-2 text-xs text-muted-foreground"
      >
        {isActive ? "Active" : "Inactive"}
        <Switch
          id="agent-active"
          checked={isActive}
          onCheckedChange={setIsActive}
        />
      </Label>
    </header>
  );
}
