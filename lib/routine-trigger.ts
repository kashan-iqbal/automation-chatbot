import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { RoutineRuns, Routines, db } from "@/db";
import { inngest, isInngestConfigured } from "@/lib/inngest/client";
import {
  ROUTINE_RUN_EVENT,
  STUCK_QUEUED_MS,
  STUCK_RUNNING_MS,
} from "@/lib/inngest/routines";

/**
 * Starting a routine now, on demand.
 *
 * The single path behind both the Run button and "run it now" in the chat.
 * It writes the same run row the scheduler writes and sends the same event,
 * so a manual run executes through exactly the same Inngest function - there
 * is no second execution path to keep in step.
 */

export type TriggerOutcome =
  | { ok: true; runId: string; routineName: string; scheduledFor: string }
  | {
      ok: false;
      reason: "not_found" | "already_running" | "not_configured";
      message: string;
      runId?: string;
    };

/** A run in one of these states has not finished, so it owns the routine. */
const IN_FLIGHT = ["queued", "running"] as const;

export async function triggerRoutineNow({
  routineId,
  userEmail,
}: {
  routineId: string;
  userEmail: string;
}): Promise<TriggerOutcome> {
  /**
   * Checked before the run row is written.
   *
   * Sending the event is what actually starts the work, so without this a
   * misconfigured key would leave a "queued" row that nothing can execute -
   * and the unique index would then block re-queueing that slot.
   */
  if (!isInngestConfigured()) {
    return {
      ok: false,
      reason: "not_configured",
      message:
        "Inngest is not configured, so the routine cannot be started. Set a real INNGEST_EVENT_KEY.",
    };
  }

  // Ownership is part of the lookup: another user's id matches no row.
  const [routine] = await db
    .select({
      id: Routines.id,
      name: Routines.name,
      agentId: Routines.agentId,
    })
    .from(Routines)
    .where(and(eq(Routines.id, routineId), eq(Routines.userEmail, userEmail)))
    .limit(1);

  if (!routine) {
    return {
      ok: false,
      reason: "not_found",
      message: "That routine no longer exists.",
    };
  }

  // Requirement: the same routine cannot be started twice at once. Checked
  // against the database rather than UI state, so a second browser tab, the
  // chat and the Run button all see the same answer.
  const [inFlight] = await db
    .select({
      id: RoutineRuns.id,
      status: RoutineRuns.status,
      createdAt: RoutineRuns.createdAt,
      startedAt: RoutineRuns.startedAt,
    })
    .from(RoutineRuns)
    .where(
      and(
        eq(RoutineRuns.routineId, routine.id),
        inArray(RoutineRuns.status, [...IN_FLIGHT])
      )
    )
    .limit(1);

  if (inFlight) {
    /**
     * An in-flight row only blocks a new run while it is plausibly alive.
     *
     * A run whose event never reached a worker - because Inngest was
     * misconfigured, or the app was never synced - stays "queued" forever,
     * and would then block this routine permanently. The hourly recovery
     * sweep cannot help, because it is itself an Inngest cron: when Inngest
     * is the thing that is broken, the recovery never runs either.
     *
     * So the check is made here too, on the path the user is actually
     * pressing.
     */
    const since = (inFlight.startedAt ?? inFlight.createdAt).getTime();
    const limit =
      inFlight.status === "running" ? STUCK_RUNNING_MS : STUCK_QUEUED_MS;
    const abandoned = Date.now() - since > limit;

    if (!abandoned) {
      return {
        ok: false,
        reason: "already_running",
        message: `${routine.name} is already running. Wait for it to finish.`,
        runId: inFlight.id,
      };
    }

    console.warn(
      `[routine-trigger] reclaiming abandoned run ${inFlight.id} (${inFlight.status})`
    );

    await db
      .update(RoutineRuns)
      .set({
        status: "failed",
        finishedAt: new Date(),
        error:
          "This run never reached a worker. Check that Inngest is configured and the app is synced.",
      })
      .where(eq(RoutineRuns.id, inFlight.id));
  }

  const scheduledFor = new Date();

  // onConflictDoNothing covers the remaining race: two clicks in the same
  // millisecond collide on (routine_id, scheduled_for) and one is dropped.
  const [created] = await db
    .insert(RoutineRuns)
    .values({
      routineId: routine.id,
      agentId: routine.agentId,
      userEmail,
      scheduledFor,
      status: "queued",
      trigger: "manual",
    })
    .onConflictDoNothing({
      target: [RoutineRuns.routineId, RoutineRuns.scheduledFor],
    })
    .returning({ id: RoutineRuns.id });

  if (!created) {
    return {
      ok: false,
      reason: "already_running",
      message: `${routine.name} was just started. Wait for it to finish.`,
    };
  }

  // The same event the hourly scheduler sends.
  await inngest.send({
    name: ROUTINE_RUN_EVENT,
    data: {
      runId: created.id,
      routineId: routine.id,
      routineName: routine.name,
      scheduledFor: scheduledFor.toISOString(),
    },
  });

  return {
    ok: true,
    runId: created.id,
    routineName: routine.name,
    scheduledFor: scheduledFor.toISOString(),
  };
}
