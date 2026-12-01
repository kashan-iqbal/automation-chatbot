import {
  Clock,
  Copy,
  FileText,
  History,
  Pause,
  RotateCcw,
  Settings2,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/**
 * Placeholder content for the parts of AgentSpace that are still UI only.
 * The agent name, description, avatar, conversation, tools and routines all
 * come from the database instead.
 */

export const PLACEHOLDER_INSTRUCTIONS =
  "You are a meticulous assistant.\n\nAlways cite your sources with links. Prefer primary sources over summaries. When evidence is thin or contradictory, say so plainly instead of guessing.";

export const AGENT_ACTIONS: {
  title: string;
  hint: string;
  icon: LucideIcon;
}[] = [
  {
    title: "Duplicate Agent",
    hint: "Create a copy with the same configuration",
    icon: Copy,
  },
  {
    title: "Pause Agent",
    hint: "Stop scheduled runs without deleting it",
    icon: Pause,
  },
  {
    title: "Reset Agent",
    hint: "Clear the conversation history",
    icon: RotateCcw,
  },
];

export const CONFIG_TABS: {
  value: string;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: "general", label: "General", icon: FileText },
  { value: "tools", label: "Tools", icon: Wrench },
  { value: "schedule", label: "Schedule", icon: Clock },
  { value: "history", label: "Routine Execution History", icon: History },
  { value: "settings", label: "Agent Settings", icon: Settings2 },
];
