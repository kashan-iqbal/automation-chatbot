import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { and, eq } from "drizzle-orm";

import { AgentConfig, db } from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid, validateDescription, validateName } from "@/lib/agent";

export const dynamic = "force-dynamic";

/** Columns a client is allowed to change, and how each one is cleaned up. */
const EDITABLE_FIELDS = {
  name: (value: string) => value.trim(),
  description: (value: string) => value.trim(),
  agentImage: (value: string) => value.trim(),
} as const;

type EditableField = keyof typeof EDITABLE_FIELDS;

/** What the client gets back - never includes userEmail. */
const AGENT_COLUMNS = {
  id: AgentConfig.id,
  name: AgentConfig.name,
  description: AgentConfig.description,
  agentImage: AgentConfig.agentImage,
  createdAt: AgentConfig.createdAt,
};

/**
 * Update one agent.
 *
 * Only the fields present in the body are written, so adding a new column
 * later means adding one entry to EDITABLE_FIELDS.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ agentId: string }> }
) {
  const { agentId } = await params;

  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  if (!isUuid(agentId)) {
    return NextResponse.json({ message: "Agent not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as Record<string, unknown>;
  const updates: Partial<Record<EditableField, string>> = {};

  for (const field of Object.keys(EDITABLE_FIELDS) as EditableField[]) {
    const value = payload[field];
    if (value === undefined) continue;

    if (typeof value !== "string") {
      return NextResponse.json(
        { message: `${field} must be a string.`, field },
        { status: 400 }
      );
    }

    updates[field] = EDITABLE_FIELDS[field](value);
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { message: "No fields to update." },
      { status: 400 }
    );
  }

  const nameError =
    updates.name !== undefined ? validateName(updates.name) : null;
  if (nameError) {
    return NextResponse.json(nameError, { status: 400 });
  }

  const descriptionError =
    updates.description !== undefined
      ? validateDescription(updates.description)
      : null;
  if (descriptionError) {
    return NextResponse.json(descriptionError, { status: 400 });
  }

  if (updates.agentImage !== undefined && !updates.agentImage) {
    return NextResponse.json(
      { message: "Agent image cannot be empty.", field: "agentImage" },
      { status: 400 }
    );
  }

  try {
    // Ownership is part of the WHERE clause: another user's agent id matches
    // no row, so it is indistinguishable from one that does not exist.
    const [agent] = await db
      .update(AgentConfig)
      .set(updates)
      .where(and(eq(AgentConfig.id, agentId), eq(AgentConfig.userEmail, email)))
      .returning(AGENT_COLUMNS);

    if (!agent) {
      return NextResponse.json(
        { message: "Agent not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ agent }, { status: 200 });
  } catch (error) {
    console.error("[api/agent/:id] failed to update agent:", error);

    return NextResponse.json(
      {
        message: "Could not save the agent. Please try again.",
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
