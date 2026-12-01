import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import type { AgentResponse } from "@/lib/openai/agent-responce-schema";
import type { RoutineSchedule, RoutineTool } from "@/lib/routine";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name"),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  credites: integer("credit").default(5),
});

export const AgentConfig = pgTable("agent_config", {
  // Postgres generates the UUID (gen_random_uuid), so ids are unguessable
  // and never leak how many agents exist.
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  // The avatar URL. This is a string, not JSON - switching it to jsonb is
  // what made `drizzle-kit push` fail with "cannot be cast automatically".
  agentImage: text("agent").notNull(),
  /** Composio session reused across runs so connections survive restarts. */
  composioSessionId: varchar("composio_session_id", { length: 255 }),
  /**
   * Toolkit slugs this agent may use, e.g. ["GMAIL", "GITHUB"].
   * Executable tool objects are fetched from Composio at run time - they hold
   * functions and cannot be serialised, so only the selection is stored.
   */
  tools: jsonb("tools").$type<string[]>().default([]).notNull(),
  /**
   * The agent's own e2b desktop sandbox.
   *
   * Stored so the same sandbox is reused for the life of the agent: pausing
   * and resuming it keeps the desktop exactly as the user left it, while
   * creating a fresh one would throw away their browser logins and files.
   */
  vmSandboxId: varchar("vm_sandbox_id", { length: 255 }),
  /** Last time the desktop was interacted with, for the idle sweep. */
  vmLastActiveAt: timestamp("vm_last_active_at", { withTimezone: true }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
});
/**
 * One row per chat turn. `userEmail` is denormalised from the agent so the
 * ownership check and the history query can both run without a join.
 */
export const ChatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => AgentConfig.id, { onDelete: "cascade" }),
    userEmail: text("user_email")
      .notNull()
      .references(() => users.email, { onDelete: "cascade" }),
    /** "user" or "assistant" */
    role: text("role").notNull(),
    content: text("content").notNull(),
    /**
     * The assistant's structured turn (type, selection, routine draft,
     * workflow state). Null for user messages and for plain-text replies.
     */
    response: jsonb("response").$type<AgentResponse>(),

    /** Which model produced this turn, so a change in behaviour is traceable. */
    model: text("model"),
    /** Tools the assistant actually called while answering. */
    toolCalls: jsonb("tool_calls").$type<string[]>().default([]).notNull(),
    /** What was authorized at the time - connection state changes over time. */
    connectedTools: jsonb("connected_tools")
      .$type<string[]>()
      .default([])
      .notNull(),
    /** End-to-end time for the assistant turn, in milliseconds. */
    latencyMs: integer("latency_ms"),

    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    // Serves both the history read and the retention sweep, which filter on
    // exactly these columns.
    index("chat_messages_agent_created_idx").on(table.agentId, table.createdAt),
    index("chat_messages_created_idx").on(table.createdAt),
  ]
);

/**
 * How long a conversation is kept.
 *
 * Chat history is working context, not a record: anything older is swept by
 * the retention job and is never read back, even before the sweep runs.
 */
export const CHAT_RETENTION_DAYS = 3;

/**
 * How long execution history is kept.
 *
 * Longer than the chat, because a run log is the only evidence of what an
 * unattended routine did while nobody was watching.
 */
export const RUN_RETENTION_DAYS = 30;

export const Tools = pgTable("tools", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description").notNull(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  icon: varchar("icon", { length: 255 }).notNull(),
  category: varchar("category", { length: 255 }).notNull(),
  isActive: boolean("is_active").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const Routines = pgTable("routines", {
  id: uuid("id").primaryKey().defaultRandom(),
  // AgentConfig's primary key is `id` (a uuid), so the FK has to match.
  agentId: uuid("agent_id")
    .notNull()
    .references(() => AgentConfig.id, { onDelete: "cascade" }),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),

  name: varchar("name").notNull(),
  goal: text("goal").notNull(),
  instructions: text("instructions").notNull(),
  // Typed so a select returns the real shape instead of `unknown`.
  schedule: jsonb("schedule").$type<RoutineSchedule>().notNull(),
  tools: jsonb("tools").$type<RoutineTool[]>().notNull(),

  isActive: boolean("is_active").default(true).notNull(),
  /** When the scheduler expects this to fire next, in UTC. */
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  /** Denormalised from the latest run so the list needs no join. */
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastRunStatus: text("last_run_status"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** What started a run. */
export const ROUTINE_RUN_TRIGGERS = ["schedule", "manual"] as const;
export type RoutineRunTrigger = (typeof ROUTINE_RUN_TRIGGERS)[number];

/** queued -> running -> completed | failed. */
export const ROUTINE_RUN_STATUSES = [
  "queued",
  "running",
  "completed",
  "failed",
] as const;

export type RoutineRunStatus = (typeof ROUTINE_RUN_STATUSES)[number];

/** One line of the execution log kept for each run. */
export type RoutineRunLog = {
  at: string;
  step: string;
  detail?: string;
};

/**
 * One execution of a routine.
 *
 * `(routine_id, scheduled_for)` is UNIQUE, and that constraint - not any
 * application check - is what prevents duplicate runs. Two cron ticks that
 * both decide a routine is due race to insert the same row; exactly one wins,
 * and only the winner enqueues the job.
 */
export const RoutineRuns = pgTable(
  "routine_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routineId: uuid("routine_id")
      .notNull()
      .references(() => Routines.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => AgentConfig.id, { onDelete: "cascade" }),
    userEmail: text("user_email")
      .notNull()
      .references(() => users.email, { onDelete: "cascade" }),

    /** The scheduled instant this run represents - the deduplication key. */
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    /**
     * How the run was started. A manual run is an explicit instruction, so it
     * goes ahead even on a deactivated routine; a scheduled one does not.
     */
    trigger: text("trigger")
      .$type<RoutineRunTrigger>()
      .default("schedule")
      .notNull(),
    status: text("status").$type<RoutineRunStatus>().default("queued").notNull(),
    /** How many times execution has been attempted, for retry visibility. */
    attempt: integer("attempt").default(0).notNull(),

    /** What the agent reported, and its structured envelope. */
    output: text("output"),
    response: jsonb("response").$type<AgentResponse>(),
    /** Which tools the run actually called. */
    toolCalls: jsonb("tool_calls").$type<string[]>().default([]).notNull(),
    logs: jsonb("logs").$type<RoutineRunLog[]>().default([]).notNull(),
    error: text("error"),

    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("routine_runs_routine_scheduled_idx").on(
      table.routineId,
      table.scheduledFor
    ),
    index("routine_runs_routine_created_idx").on(
      table.routineId,
      table.createdAt
    ),
  ]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Agent = typeof AgentConfig.$inferSelect;
export type NewAgent = typeof AgentConfig.$inferInsert;
export type ChatMessage = typeof ChatMessages.$inferSelect;
export type NewChatMessage = typeof ChatMessages.$inferInsert;
export type ToolRecord = typeof Tools.$inferSelect;
export type NewToolRecord = typeof Tools.$inferInsert;
export type Routine = typeof Routines.$inferSelect;
export type NewRoutine = typeof Routines.$inferInsert;
export type RoutineRun = typeof RoutineRuns.$inferSelect;
export type NewRoutineRun = typeof RoutineRuns.$inferInsert;
