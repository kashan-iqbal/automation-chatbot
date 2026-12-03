import { and, eq, lt } from "drizzle-orm";

import { AgentConfig, RoutineRuns, Routines, db } from "@/db";
import { inngest } from "@/lib/inngest/client";
import { computeNextRun } from "@/lib/routine-schedule";
import {
  ToolkitNotConnectedError,
  claimRun,
  executeRoutine,
  finishRun,
  loadRunContext,
  recordAttempt,
} from "@/lib/routine-runner";

/**
 * Scheduling and execution of agent routines.
 *
 * Two functions, deliberately separate:
 *
 *   routineScheduler  - an hourly cron that decides what is due and queues it
 *   routineExecutor   - one event per queued run, executed step by step
 *
 * Splitting them keeps the cron fast and bounded (it only writes rows and
 * sends events) while each execution gets its own retries, its own timeout
 * and its own place in the Inngest dashboard.
 */

/** How far ahead each tick looks. Matches the cron interval. */
const WINDOW_MS = 60 * 60 * 1000;

/**
 * How far back it also looks.
 *
 * A deploy, an outage or a missed tick would otherwise drop a run silently.
 * Re-examining the previous hour is safe because the unique index on
 * (routine_id, scheduled_for) rejects anything already queued.
 */
const CATCHUP_MS = 60 * 60 * 1000;

/** Most occurrences queued for one routine in a single tick. */
const MAX_OCCURRENCES = 5;

/**
 * A row still "queued" this long after it was written never reached a worker
 * - almost always because sending its event failed after the insert had
 * already committed. The unique index would block re-queueing it, so the
 * event is re-sent instead.
 */
export const STUCK_QUEUED_MS = 10 * 60 * 1000;

/**
 * A row left "running" this long lost its worker mid-flight. Nothing will
 * ever finish it, so it is failed rather than left looking busy forever.
 */
export const STUCK_RUNNING_MS = 60 * 60 * 1000;

/** Never recover more than this in one tick. */
const RECOVERY_LIMIT = 50;

export const ROUTINE_RUN_EVENT = "routine/run.queued";

type QueuedRun = {
  runId: string;
  routineId: string;
  routineName: string;
  scheduledFor: string;
};

/**
 * Every moment this routine should fire inside the window.
 *
 * Normally one. More only when earlier ticks were missed and the catch-up
 * window covers several.
 */
function occurrencesInWindow(
  schedule: Parameters<typeof computeNextRun>[0],
  from: Date,
  until: Date
): Date[] {
  const found: Date[] = [];
  let cursor = from;

  for (let step = 0; step < MAX_OCCURRENCES; step += 1) {
    const next = computeNextRun(schedule, cursor);
    if (!next || next > until) break;

    found.push(next);
    cursor = next;
  }

  return found;
}

/**
 * Puts runs that fell through the cracks back on track.
 *
 * Two cases, both invisible without this: a run whose event was never
 * delivered, and a run whose worker disappeared while it was executing.
 * Re-sending an event is safe because claiming is atomic - a worker that is
 * genuinely still running refuses the second claim.
 */
export async function recoverStalledRuns(
  now: Date = new Date()
): Promise<QueuedRun[]> {
  // 1. Abandoned mid-execution: nothing is coming back to finish these.
  const abandoned = await db
    .select({ id: RoutineRuns.id, routineId: RoutineRuns.routineId })
    .from(RoutineRuns)
    .where(
      and(
        eq(RoutineRuns.status, "running"),
        lt(RoutineRuns.startedAt, new Date(now.getTime() - STUCK_RUNNING_MS))
      )
    )
    .limit(RECOVERY_LIMIT);

  for (const run of abandoned) {
    await finishRun({
      runId: run.id,
      routineId: run.routineId,
      status: "failed",
      error: "The run stopped before it finished and was not resumed.",
    });
  }

  // 2. Queued but never picked up: re-send the event rather than re-insert
  //    the row, which the unique index would refuse.
  const orphaned = await db
    .select({
      runId: RoutineRuns.id,
      routineId: RoutineRuns.routineId,
      routineName: Routines.name,
      scheduledFor: RoutineRuns.scheduledFor,
    })
    .from(RoutineRuns)
    .innerJoin(Routines, eq(RoutineRuns.routineId, Routines.id))
    .where(
      and(
        eq(RoutineRuns.status, "queued"),
        lt(RoutineRuns.createdAt, new Date(now.getTime() - STUCK_QUEUED_MS))
      )
    )
    .limit(RECOVERY_LIMIT);

  return orphaned.map((run) => ({
    runId: run.runId,
    routineId: run.routineId,
    routineName: run.routineName,
    scheduledFor: run.scheduledFor.toISOString(),
  }));
}

/**
 * Finds every routine due inside the window and inserts one run row for each.
 *
 * Exported so the scheduling decision can be exercised directly, without a
 * cron tick: it is the part most worth testing and the hardest to observe
 * from inside a step.
 *
 * Returns only the runs this call actually created.
 */
export async function queueDueRuns(now: Date = new Date()): Promise<QueuedRun[]> {
  const windowStart = new Date(now.getTime() - CATCHUP_MS);
  const windowEnd = new Date(now.getTime() + WINDOW_MS);

  // Paused routines are never considered, so pausing takes effect at the next
  // tick without disturbing anything already queued.
  const routines = await db
    .select({
      id: Routines.id,
      name: Routines.name,
      schedule: Routines.schedule,
      agentId: Routines.agentId,
      userEmail: Routines.userEmail,
    })
    .from(Routines)
    .innerJoin(AgentConfig, eq(Routines.agentId, AgentConfig.id))
    .where(eq(Routines.isActive, true));

  const enqueued: QueuedRun[] = [];

  for (const routine of routines) {
    // Kept current for the UI even when nothing is due this hour.
    const upcoming = computeNextRun(routine.schedule, now);

    await db
      .update(Routines)
      .set({ nextRunAt: upcoming })
      .where(eq(Routines.id, routine.id));

    const due = occurrencesInWindow(routine.schedule, windowStart, windowEnd);

    for (const scheduledFor of due) {
      // The insert is the lock. Two ticks that both believe this routine is
      // due race here, and the unique index lets exactly one through - only
      // that one gets a row back, so only that one sends an event.
      const [created] = await db
        .insert(RoutineRuns)
        .values({
          routineId: routine.id,
          agentId: routine.agentId,
          userEmail: routine.userEmail,
          scheduledFor,
          status: "queued",
        })
        .onConflictDoNothing({
          target: [RoutineRuns.routineId, RoutineRuns.scheduledFor],
        })
        .returning({ id: RoutineRuns.id });

      if (!created) continue;

      enqueued.push({
        runId: created.id,
        routineId: routine.id,
        routineName: routine.name,
        scheduledFor: scheduledFor.toISOString(),
      });
    }
  }

  return enqueued;
}

/**
 * Runs every 60 minutes, finds the routines due in the next 60, and queues
 * exactly one execution for each.
 */
export const routineScheduler = inngest.createFunction(
  {
    id: "routine-scheduler",
    name: "Queue due routine runs",
    // The work is idempotent - a retry re-reads the schedule and the unique
    // index refuses anything already queued.
    retries: 2,
  },
  { cron: "0 * * * *" },
  async ({ step }) => {
    // Recovery first: a run already written and overlooked matters more
    // than one that is merely upcoming.
    const recovered = await step.run("recover-stalled-runs", () =>
      recoverStalledRuns()
    );

    const queued = await step.run("find-and-queue-due-runs", () =>
      queueDueRuns()
    );

    const toSend = [...recovered, ...queued];
    if (toSend.length === 0) return { queued: 0, recovered: 0 };

    // Sent after the rows exist. If this step fails, Inngest retries it alone
    // - the rows are already written and are never inserted twice, and the
    // recovery pass above catches anything that still slips through.
    await step.sendEvent(
      "send-routine-run-events",
      toSend.map((run) => ({ name: ROUTINE_RUN_EVENT, data: run }))
    );

    return {
      queued: queued.length,
      recovered: recovered.length,
      runs: toSend,
    };
  }
);

/**
 * Executes one queued routine run.
 *
 * Each stage is its own `step.run`, so a failure part-way through resumes
 * from the stage that failed rather than repeating the work before it - the
 * agent is never asked to send the same email twice because saving the
 * results failed.
 */
export const routineExecutor = inngest.createFunction(
  {
    id: "routine-executor",
    name: "Execute an agent routine",
    retries: 3,
    // One model turn carries every tool schema, so unbounded fan-out would
    // be both slow and expensive.
    concurrency: { limit: 5 },
    // A duplicate delivery of the same run is dropped before any work.
    idempotency: "event.data.runId",
    /**
     * Reached only once every retry is exhausted. The run is marked failed
     * here rather than inside the handler, so a transient error that later
     * succeeds never leaves a "failed" row behind.
     */
    onFailure: async ({ event, error }) => {
      const original = (event as { data?: { event?: { data?: QueuedRun } } })
        ?.data?.event?.data;

      if (!original?.runId) return;

      try {
        const context = await loadRunContext(original.runId);
        if (!context || context.runStatus === "completed") return;

        await finishRun({
          runId: original.runId,
          routineId: context.routineId,
          status: "failed",
          error: error?.message ?? "The run failed.",
          nextRunAt: computeNextRun(context.schedule, new Date()),
        });
      } catch (failure) {
        console.error("[routine-executor] could not record failure:", failure);
      }
    },
  },
  { event: ROUTINE_RUN_EVENT },
  async ({ event, step, attempt }) => {
    const { runId } = event.data as QueuedRun;

    // 1. Load the routine, its agent and the user it belongs to.
    const context = await step.run("load-context", () => loadRunContext(runId));

    if (!context) return { skipped: "run no longer exists" };

    // A deactivated routine is skipped only when the schedule started it.
    // Pressing Run, or asking for it in the chat, is an explicit instruction
    // that outranks the schedule flag.
    if (!context.isActive && context.trigger === "schedule") {
      await step.run("mark-paused", () =>
        finishRun({
          runId,
          routineId: context.routineId,
          status: "failed",
          error: "The routine was deactivated before this run started.",
          nextRunAt: null,
        })
      );

      return { skipped: "routine is paused" };
    }

    // 2. Claim it. The update is conditional on the row still being queued,
    //    so a duplicate delivery that slipped past idempotency stops here.
    const claimed = await step.run("mark-running", async () => {
      const acquired = await claimRun(runId);
      if (acquired) await recordAttempt(runId, attempt + 1);
      return acquired;
    });

    if (!claimed) return { skipped: "already claimed by another run" };

    // 3. The work itself: Composio session, tools, and the agent turn.
    const execution = await step.run("execute-agent", async () => {
      try {
        return await executeRoutine(context);
      } catch (error) {
        if (error instanceof ToolkitNotConnectedError) {
          // Retrying cannot reconnect an app, so fail immediately with a
          // reason the user can act on instead of burning three attempts.
          await finishRun({
            runId,
            routineId: context.routineId,
            status: "failed",
            error: error.message,
            nextRunAt: computeNextRun(context.schedule, new Date()),
          });

          return null;
        }

        throw error;
      }
    });

    if (!execution) return { status: "failed", reason: "tools not connected" };

    // 4. Store the output, logs and tool calls, and schedule the next run.
    await step.run("save-results", () =>
      finishRun({
        runId,
        routineId: context.routineId,
        status: "completed",
        execution,
        nextRunAt: computeNextRun(context.schedule, new Date()),
      })
    );

    return {
      status: "completed",
      runId,
      toolCalls: execution.toolCalls,
    };
  }
);
