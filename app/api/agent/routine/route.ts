import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { and, desc, eq } from "drizzle-orm";

import { AgentConfig, Routines, db } from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import { routineSchema } from "@/lib/openai/agent-responce-schema";

export const dynamic = "force-dynamic";

/**
 * Routines for one agent, newest first.
 *
 * Query: ?agentId=<uuid>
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
    const routines = await db
      .select({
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
      })
      .from(Routines)
      // Scoped by owner as well as agent, so an id alone grants nothing.
      .where(
        and(eq(Routines.agentId, agentId), eq(Routines.userEmail, email))
      )
      .orderBy(desc(Routines.createdAt));

    return NextResponse.json(
      { routines },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("[api/agent/routine] failed to list routines:", error);
    return NextResponse.json(
      { message: "Could not load routines." },
      { status: 500 }
    );
  }
}

/**
 * Save a routine the user confirmed in the chat.
 *
 * Body: { agentId: uuid, routine: RoutineDraft }
 *
 * This only stores the routine. Scheduling and execution are not wired up yet,
 * so `nextRunAt` stays null until a scheduler owns it.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { agentId, routine } = (body ?? {}) as {
    agentId?: unknown;
    routine?: unknown;
  };

  if (typeof agentId !== "string" || !isUuid(agentId)) {
    return NextResponse.json(
      { message: "A valid agentId is required.", field: "agentId" },
      { status: 400 }
    );
  }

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
    // Ownership: the agent must belong to the signed-in user.
    const [agent] = await db
      .select({ id: AgentConfig.id })
      .from(AgentConfig)
      .where(and(eq(AgentConfig.id, agentId), eq(AgentConfig.userEmail, email)))
      .limit(1);

    if (!agent) {
      return NextResponse.json(
        { message: "Agent not found." },
        { status: 404 }
      );
    }

    const [created] = await db
      .insert(Routines)
      .values({
        agentId: agent.id,
        userEmail: email,
        name: draft.name,
        goal: draft.goal,
        instructions: draft.instructions,
        schedule: draft.schedule,
        tools: draft.tools,
      })
      .returning({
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
      });

    return NextResponse.json({ routine: created }, { status: 201 });
  } catch (error) {
    console.error("[api/agent/routine] failed to create routine:", error);

    return NextResponse.json(
      {
        message: "Could not save the routine. Please try again.",
        error:
          process.env.NODE_ENV === "production"
            ? undefined
            : error instanceof Error
              ? error.message
              : String(error),
      },
      { status: 500 }
    );
  }
}
