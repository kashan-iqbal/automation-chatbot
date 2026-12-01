import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { and, desc, eq } from "drizzle-orm";

import { AgentConfig, RoutineRuns, Routines, db } from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import { withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";

/** Upper bound so one account cannot ask for an unbounded result set. */
const MAX_RUNS = 50;

/**
 * Execution history for one agent's routines, newest first.
 *
 * Query: ?agentId=<uuid>
 *
 * Scoped by owner as well as agent, so another user's id matches no rows and
 * is indistinguishable from an agent that never existed.
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const agentId = new URL(request.url).searchParams.get("agentId");

  if (!agentId || !isUuid(agentId)) {
    return NextResponse.json(
      { message: "A valid agentId is required.", field: "agentId" },
      { status: 400 }
    );
  }

  try {
    const runs = await withDbRetry(() =>
      db
        .select({
          id: RoutineRuns.id,
          routineId: RoutineRuns.routineId,
          // The routine may since have been renamed; the run shows its
          // current name rather than storing a stale copy.
          routineName: Routines.name,
          status: RoutineRuns.status,
          attempt: RoutineRuns.attempt,
          output: RoutineRuns.output,
          toolCalls: RoutineRuns.toolCalls,
          logs: RoutineRuns.logs,
          error: RoutineRuns.error,
          scheduledFor: RoutineRuns.scheduledFor,
          startedAt: RoutineRuns.startedAt,
          finishedAt: RoutineRuns.finishedAt,
          createdAt: RoutineRuns.createdAt,
        })
        .from(RoutineRuns)
        .innerJoin(Routines, eq(RoutineRuns.routineId, Routines.id))
        .innerJoin(AgentConfig, eq(RoutineRuns.agentId, AgentConfig.id))
        .where(
          and(
            eq(RoutineRuns.agentId, agentId),
            eq(RoutineRuns.userEmail, email),
            eq(AgentConfig.userEmail, email)
          )
        )
        .orderBy(desc(RoutineRuns.createdAt))
        .limit(MAX_RUNS)
    );

    return NextResponse.json(
      { runs },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("[api/agent/runs] failed to list runs:", error);

    return NextResponse.json(
      { message: "Could not load the execution history." },
      { status: 503 }
    );
  }
}
