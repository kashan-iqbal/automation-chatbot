import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { and, eq } from "drizzle-orm";

import { RoutineRuns, Routines, db } from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";

export const dynamic = "force-dynamic";

/**
 * The state of one run.
 *
 * Polled by the Run button while a routine executes, so it is kept small:
 * status, the outcome, and nothing the caller does not need.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ runId: string }> }
) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { runId } = await context.params;

  if (!runId || !isUuid(runId)) {
    return NextResponse.json(
      { message: "A valid run id is required.", field: "runId" },
      { status: 400 }
    );
  }

  try {
    const [run] = await db
      .select({
        id: RoutineRuns.id,
        routineId: RoutineRuns.routineId,
        routineName: Routines.name,
        status: RoutineRuns.status,
        trigger: RoutineRuns.trigger,
        attempt: RoutineRuns.attempt,
        output: RoutineRuns.output,
        toolCalls: RoutineRuns.toolCalls,
        error: RoutineRuns.error,
        startedAt: RoutineRuns.startedAt,
        finishedAt: RoutineRuns.finishedAt,
      })
      .from(RoutineRuns)
      .innerJoin(Routines, eq(RoutineRuns.routineId, Routines.id))
      // Owner-scoped, so a run id alone reveals nothing.
      .where(and(eq(RoutineRuns.id, runId), eq(RoutineRuns.userEmail, email)))
      .limit(1);

    if (!run) {
      return NextResponse.json({ message: "Run not found." }, { status: 404 });
    }

    return NextResponse.json(
      { run },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("[api/agent/runs] failed to read a run:", error);

    return NextResponse.json(
      { message: "Could not read the run." },
      { status: 503 }
    );
  }
}
