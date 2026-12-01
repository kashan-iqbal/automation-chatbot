import type { RoutineDraft } from "@/lib/openai/agent-responce-schema";

/**
 * Shared routine helpers used by both the chat card and the Schedule tab.
 *
 * Nothing here executes a routine. `nextRunAt` is a *projection* of the stored
 * schedule so the list can say when a routine would next fire - the row's
 * `next_run_at` column stays null until a scheduler owns it.
 */

export type RoutineSchedule = RoutineDraft["schedule"];
export type RoutineTool = RoutineDraft["tools"][number];

/** One saved routine, as the API returns it. */
export type RoutineRecord = {
  id: string;
  name: string;
  goal: string;
  instructions: string;
  schedule: RoutineSchedule;
  tools: RoutineTool[];
  isActive: boolean;
  nextRunAt: string | null;
  /** Set by the Inngest executor after each run. */
  lastRunAt: string | null;
  lastRunStatus: string | null;
  createdAt: string;
};

export const DAY_LABELS: Record<string, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};

const DAY_INDEX: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const FREQUENCY_LABELS: Record<RoutineSchedule["frequency"], string> = {
  once: "Once",
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{1,2}:\d{2}$/;

/**
 * Which required fields are still missing.
 *
 * The Create button only lights up once this is empty, so a half-collected
 * draft can never be saved.
 */
export function missingRoutineFields(
  routine: Pick<RoutineDraft, "name" | "goal" | "instructions" | "schedule">
): string[] {
  const missing: string[] = [];
  const schedule = routine.schedule;

  if (!routine.name?.trim()) missing.push("name");
  if (!routine.goal?.trim()) missing.push("goal");
  if (!routine.instructions?.trim()) missing.push("instructions");
  if (!schedule?.startDate || !DATE_PATTERN.test(schedule.startDate)) {
    missing.push("date");
  }
  if (!schedule?.time || !TIME_PATTERN.test(schedule.time)) missing.push("time");
  if (!schedule?.frequency) missing.push("frequency");

  return missing;
}

export const isRoutineComplete = (
  routine: Pick<RoutineDraft, "name" | "goal" | "instructions" | "schedule">
) => missingRoutineFields(routine).length === 0;

/** "Every day", "Every Mon, Wed", "Once". */
export function describeFrequency(schedule: RoutineSchedule): string {
  const base = FREQUENCY_LABELS[schedule.frequency] ?? schedule.frequency;

  // A one-off never repeats, so listing weekdays beside it is noise - models
  // fill that array in even when they set frequency to "once".
  if (schedule.frequency === "once") return base;

  const days = (schedule.weekDays ?? [])
    .map((day) => DAY_LABELS[day] ?? day)
    .join(", ");

  if (!days) return base;
  if (schedule.frequency === "weekly" || schedule.frequency === "daily") {
    return `Every ${days}`;
  }

  return `${base} · ${days}`;
}

/** The first scheduled moment, read in the browser's local time. */
function parseStart(schedule: RoutineSchedule): Date | null {
  if (!schedule?.startDate || !schedule?.time) return null;
  if (!DATE_PATTERN.test(schedule.startDate)) return null;
  if (!TIME_PATTERN.test(schedule.time)) return null;

  const [year, month, day] = schedule.startDate.split("-").map(Number);
  const [hours, minutes] = schedule.time.split(":").map(Number);

  const start = new Date(year, month - 1, day, hours, minutes, 0, 0);
  return Number.isNaN(start.getTime()) ? null : start;
}

/**
 * When this routine would next run, projected from the schedule.
 *
 * Dates are read in the viewer's local timezone rather than
 * `schedule.timezone`, so the label is shown alongside the timezone the
 * routine was created with.
 */
export function nextRunAt(
  schedule: RoutineSchedule,
  now: Date = new Date()
): Date | null {
  const start = parseStart(schedule);
  if (!start) return null;
  // A one-off that has already passed has no next run.
  if (schedule.frequency === "once") return start > now ? start : null;

  const cursor = new Date(start);

  if (schedule.frequency === "monthly") {
    for (let step = 0; step < 240 && cursor <= now; step += 1) {
      cursor.setMonth(cursor.getMonth() + 1);
    }

    return cursor > now ? cursor : null;
  }

  const days = new Set(
    (schedule.weekDays ?? [])
      .map((day) => DAY_INDEX[day])
      .filter((index): index is number => index !== undefined)
  );

  // A weekly routine with no days named repeats on the start day's weekday.
  const stepDays = schedule.frequency === "weekly" && days.size === 0 ? 7 : 1;

  for (let step = 0; step < 800; step += 1) {
    if (cursor > now && (days.size === 0 || days.has(cursor.getDay()))) {
      return new Date(cursor);
    }

    cursor.setDate(cursor.getDate() + stepDays);
  }

  return null;
}

const RUN_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

/** "Apr 28, 8:00 AM", or null when the schedule cannot be read. */
export function formatNextRun(
  schedule: RoutineSchedule,
  now: Date = new Date()
): string | null {
  const next = nextRunAt(schedule, now);
  if (!next) return null;

  return next.toLocaleString(undefined, RUN_FORMAT);
}

/**
 * The run line for one routine in the list.
 *
 * A one-off whose date has passed reads "Scheduled ..." rather than
 * "Next run ...": nothing executes routines yet, so claiming it ran would
 * be a lie.
 */
export function describeNextRun(
  schedule: RoutineSchedule,
  now: Date = new Date()
): string {
  const next = nextRunAt(schedule, now);
  if (next) return `Next run ${next.toLocaleString(undefined, RUN_FORMAT)}`;

  const start = parseStart(schedule);
  if (start) return `Scheduled ${start.toLocaleString(undefined, RUN_FORMAT)}`;

  return "Schedule not set";
}

/** "Apr 28, 2026" from a YYYY-MM-DD string. */
export function formatStartDate(schedule: RoutineSchedule): string {
  const start = parseStart(schedule);
  if (!start) return schedule?.startDate || "Not set";

  return start.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The message pushed into the chat when the user edits a routine.
 *
 * It carries every current value so the agent can change one field and keep
 * the rest, rather than re-interviewing the user from scratch.
 */
export function routineEditPrompt(routine: RoutineRecord): string {
  const { schedule } = routine;
  const days = (schedule.weekDays ?? [])
    .map((day) => DAY_LABELS[day] ?? day)
    .join(", ");
  const tools = (routine.tools ?? []).map((tool) => tool.slug).join(", ");

  return [
    `I want to edit my existing routine "${routine.name}".`,
    "",
    "Its current setup is:",
    `- Goal: ${routine.goal}`,
    `- Instructions: ${routine.instructions}`,
    `- Start date: ${schedule.startDate}`,
    `- Time: ${schedule.time} (${schedule.timezone})`,
    `- Frequency: ${schedule.frequency}${days ? ` on ${days}` : ""}`,
    `- Tools: ${tools || "none"}`,
    "",
    "Ask me what I would like to change. Keep every other value exactly as it",
    "is, and show me the updated routine for confirmation.",
  ].join("\n");
}

/** One line of a run's execution log. */
export type RoutineRunLogEntry = {
  at: string;
  step: string;
  detail?: string;
};

/** One recorded execution, as the runs endpoint returns it. */
export type RoutineRunRecord = {
  id: string;
  routineId: string;
  routineName: string;
  status: "queued" | "running" | "completed" | "failed";
  attempt: number;
  output: string | null;
  toolCalls: string[];
  logs: RoutineRunLogEntry[];
  error: string | null;
  scheduledFor: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

/** How long a finished run took, as "1m 12s" or "4s". */
export function formatDuration(
  startedAt: string | null,
  finishedAt: string | null
): string | null {
  if (!startedAt || !finishedAt) return null;

  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;

  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}
