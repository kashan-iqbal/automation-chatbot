import { lt } from "drizzle-orm";

import {
  CHAT_RETENTION_DAYS,
  ChatMessages,
  RUN_RETENTION_DAYS,
  RoutineRuns,
  db,
} from "@/db";
import { inngest } from "@/lib/inngest/client";

/**
 * Deletes history past its retention window.
 *
 * Both tables grow with every message and every scheduled run, and neither is
 * a permanent record - the chat is working context, the run log is evidence
 * of recent unattended work. Reads already filter to the same windows, so
 * this sweep reclaims storage rather than changing what anyone sees.
 */

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000);

/** Exported so the sweep can be run directly rather than waiting for the cron. */
export async function sweepExpiredHistory(now: Date = new Date()) {
  const chatFloor = new Date(now.getTime() - CHAT_RETENTION_DAYS * 86_400_000);
  const runFloor = new Date(now.getTime() - RUN_RETENTION_DAYS * 86_400_000);

  const chat = await db
    .delete(ChatMessages)
    .where(lt(ChatMessages.createdAt, chatFloor))
    .returning({ id: ChatMessages.id });

  const runs = await db
    .delete(RoutineRuns)
    .where(lt(RoutineRuns.createdAt, runFloor))
    .returning({ id: RoutineRuns.id });

  return {
    chatMessagesDeleted: chat.length,
    routineRunsDeleted: runs.length,
    chatFloor: chatFloor.toISOString(),
    runFloor: runFloor.toISOString(),
  };
}

export const historyRetentionSweep = inngest.createFunction(
  {
    id: "history-retention-sweep",
    name: "Delete expired chat and run history",
    retries: 2,
  },
  // Daily, at a quiet hour. Deleting is idempotent, so a repeated run after a
  // failure simply finds less to do.
  { cron: "15 3 * * *" },
  async ({ step }) => {
    const result = await step.run("sweep-expired-history", () =>
      sweepExpiredHistory()
    );

    console.info(
      `[retention] removed ${result.chatMessagesDeleted} chat messages and ${result.routineRunsDeleted} run records`
    );

    return result;
  }
);

/** Kept for the summary line above; avoids importing the helper twice. */
export const retentionWindows = {
  chatDays: CHAT_RETENTION_DAYS,
  runDays: RUN_RETENTION_DAYS,
  chatFloor: () => daysAgo(CHAT_RETENTION_DAYS),
  runFloor: () => daysAgo(RUN_RETENTION_DAYS),
};
