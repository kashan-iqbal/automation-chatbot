import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { and, eq } from "drizzle-orm";

import { Routines, db } from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import { routineSchema } from "@/lib/openai/agent-responce-schema";
import { computeNextRun } from "@/lib/routine-schedule";

export const dynamic = "force-dynamic";

/** Every column the client renders. Shared by both handlers. */
const ROUTINE_COLUMNS = {
  id: Routines.id,
  name: Routines.name,
  goal: Routines.goal,
  instructions: Routines.instructions,
  schedule: Routines.schedule,
  tools: Routines.tools,
  isActive: Routines.isActive,
  nextRunAt: Routines.nextRunAt,
  lastRunAt: Routines.lastRunAt,
  lastRunStatus: Routines.lastRunStatus,
  createdAt: Routines.createdAt,
};

type RouteContext = { params: Promise<{ routineId: string }> };

/**
 * Both handlers are scoped by `userEmail` as well as id, so a routine id
 * belonging to someone else simply does not exist here - no row is read,
 * changed or removed, and the response is the same 404 either way.
 */
async function authorize(context: RouteContext) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return {
      error: NextResponse.json({ message: "Unauthorized" }, { status: 401 }),
    } as const;
  }

  const { routineId } = await context.params;

  if (!routineId || !isUuid(routineId)) {
    return {
      error: NextResponse.json(
        { message: "A valid routine id is required.", field: "routineId" },
        { status: 400 }
      ),
    } as const;
  }

  return { email, routineId } as const;
}

/**
 * Replace a routine the user edited through the chat.
 *
 * Body: { routine: RoutineDraft }
 */
export async function PUT(request: Request, context: RouteContext) {
  const auth = await authorize(context);
  if ("error" in auth) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { routine } = (body ?? {}) as { routine?: unknown };

  // The draft came from a model, so it is validated like any other input.
  const parsed = routineSchema.safeParse(routine);

  if (!parsed.success) {
    return NextResponse.json(
      {
        message: "The routine is incomplete.",
        field: "routine",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const draft = parsed.data;

  try {
    const [updated] = await db
      .update(Routines)
      .set({
        name: draft.name,
        goal: draft.goal,
        instructions: draft.instructions,
        schedule: draft.schedule,
        tools: draft.tools,
        // The schedule moved, so any projected run time is stale. It stays
        // null until a scheduler owns this column.
        nextRunAt: null,
      })
      .where(
        and(
          eq(Routines.id, auth.routineId),
          eq(Routines.userEmail, auth.email)
        )
      )
      .returning(ROUTINE_COLUMNS);

    if (!updated) {
      return NextResponse.json(
        { message: "Routine not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ routine: updated }, { status: 200 });
  } catch (error) {
    console.error("[api/agent/routine] failed to update routine:", error);

    return NextResponse.json(
      { message: "Could not update the routine. Please try again." },
      { status: 500 }
    );
  }
}

/**
 * Activate or deactivate one routine.
 *
 * Body: { isActive: boolean }
 *
 * The scheduler only ever considers active routines, so this is what stops a
 * routine running without deleting it or losing its history.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await authorize(context);
  if ("error" in auth) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { isActive } = (body ?? {}) as { isActive?: unknown };

  if (typeof isActive !== "boolean") {
    return NextResponse.json(
      { message: "isActive must be true or false.", field: "isActive" },
      { status: 400 }
    );
  }

  try {
    const [existing] = await db
      .select({ id: Routines.id, schedule: Routines.schedule })
      .from(Routines)
      .where(
        and(
          eq(Routines.id, auth.routineId),
          eq(Routines.userEmail, auth.email)
        )
      )
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { message: "Routine not found." },
        { status: 404 }
      );
    }

    const [updated] = await db
      .update(Routines)
      .set({
        isActive,
        // A paused routine has no next run, and a resumed one needs a fresh
        // projection rather than whichever moment has since passed.
        nextRunAt: isActive ? computeNextRun(existing.schedule, new Date()) : null,
      })
      .where(
        and(
          eq(Routines.id, auth.routineId),
          eq(Routines.userEmail, auth.email)
        )
      )
      .returning(ROUTINE_COLUMNS);

    return NextResponse.json({ routine: updated }, { status: 200 });
  } catch (error) {
    console.error("[api/agent/routine] failed to change active state:", error);

    return NextResponse.json(
      { message: "Could not update the routine. Please try again." },
      { status: 500 }
    );
  }
}

/** Permanently remove one routine. */
export async function DELETE(_request: Request, context: RouteContext) {
  const auth = await authorize(context);
  if ("error" in auth) return auth.error;

  try {
    const [deleted] = await db
      .delete(Routines)
      .where(
        and(
          eq(Routines.id, auth.routineId),
          eq(Routines.userEmail, auth.email)
        )
      )
      .returning({ id: Routines.id });

    if (!deleted) {
      return NextResponse.json(
        { message: "Routine not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ id: deleted.id }, { status: 200 });
  } catch (error) {
    console.error("[api/agent/routine] failed to delete routine:", error);

    return NextResponse.json(
      { message: "Could not delete the routine. Please try again." },
      { status: 500 }
    );
  }
}
