import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import { triggerRoutineNow } from "@/lib/routine-trigger";

export const dynamic = "force-dynamic";

/**
 * Run one routine now, without waiting for its schedule.
 *
 * The handler owns nothing but authentication - the work goes through
 * `triggerRoutineNow`, the same path the chat uses, which queues the run and
 * sends it to the same Inngest function the scheduler does.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ routineId: string }> }
) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { routineId } = await context.params;

  if (!routineId || !isUuid(routineId)) {
    return NextResponse.json(
      { message: "A valid routine id is required.", field: "routineId" },
      { status: 400 }
    );
  }

  try {
    const result = await triggerRoutineNow({ routineId, userEmail: email });

    if (!result.ok) {
      // 409: the request was understood, but the routine is busy.
      return NextResponse.json(
        { message: result.message, reason: result.reason, runId: result.runId },
        {
          status:
            result.reason === "not_found"
              ? 404
              : result.reason === "not_configured"
                ? 503
                : 409,
        }
      );
    }

    return NextResponse.json(
      {
        runId: result.runId,
        routineName: result.routineName,
        scheduledFor: result.scheduledFor,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("[api/agent/routine/run] failed to trigger:", error);

    return NextResponse.json(
      { message: "Could not start the routine. Please try again." },
      { status: 500 }
    );
  }
}
