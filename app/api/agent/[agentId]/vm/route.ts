import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import { isTransientDbError } from "@/lib/db-retry";
import {
  MissingE2BKeyError,
  endDesktop,
  getDesktopState,
  isDesktopConfigured,
  keepDesktopAlive,
  pauseDesktop,
  startDesktop,
} from "@/lib/e2b/desktop";

export const dynamic = "force-dynamic";

/** Creating or resuming a sandbox is slow; it must not be cut off at 15s. */
export const maxDuration = 120;

const ACTIONS = ["start", "pause", "keepalive", "end"] as const;
type Action = (typeof ACTIONS)[number];

async function authorize(context: { params: Promise<{ agentId: string }> }) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return {
      error: NextResponse.json({ message: "Unauthorized" }, { status: 401 }),
    } as const;
  }

  const { agentId } = await context.params;

  if (!agentId || !isUuid(agentId)) {
    return {
      error: NextResponse.json(
        { message: "A valid agentId is required.", field: "agentId" },
        { status: 400 }
      ),
    } as const;
  }

  return { email, agentId } as const;
}

/** The desktop's state. Reading it never wakes a paused sandbox. */
export async function GET(
  request: Request,
  context: { params: Promise<{ agentId: string }> }
) {
  const auth = await authorize(context);
  if ("error" in auth) return auth.error;

  // `?light=1` is the polling form: it answers from the control API alone and
  // runs nothing inside the sandbox, so the browser can watch a desktop that
  // the agent is driving without slowing it down.
  const light = new URL(request.url).searchParams.get("light") === "1";

  if (!isDesktopConfigured()) {
    return NextResponse.json(
      { configured: false, state: "none", streamUrl: null },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  try {
    const session = await getDesktopState(auth.agentId, auth.email, { light });

    return NextResponse.json(
      { configured: true, ...session },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("[api/agent/vm] failed to read desktop state:", error);

    return NextResponse.json(
      {
        message: isTransientDbError(error)
          ? "Could not reach the database."
          : "Could not reach the VM desktop.",
      },
      { status: 503 }
    );
  }
}

/**
 * Change the desktop's state.
 *
 * Body: { action: "start" | "pause" | "keepalive" | "end" }
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ agentId: string }> }
) {
  const auth = await authorize(context);
  if ("error" in auth) return auth.error;

  if (!isDesktopConfigured()) {
    return NextResponse.json(
      {
        message:
          "VM desktops are not configured. Add E2B_API_KEY to your environment.",
        configured: false,
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { action } = (body ?? {}) as { action?: unknown };

  if (typeof action !== "string" || !ACTIONS.includes(action as Action)) {
    return NextResponse.json(
      { message: `action must be one of: ${ACTIONS.join(", ")}.`, field: "action" },
      { status: 400 }
    );
  }

  try {
    switch (action as Action) {
      case "start": {
        const session = await startDesktop(auth.agentId, auth.email);
        return NextResponse.json({ configured: true, ...session }, { status: 200 });
      }

      case "pause": {
        const session = await pauseDesktop(auth.agentId, auth.email);
        return NextResponse.json({ configured: true, ...session }, { status: 200 });
      }

      case "keepalive": {
        const alive = await keepDesktopAlive(auth.agentId, auth.email);
        return NextResponse.json({ alive }, { status: 200 });
      }

      case "end": {
        await endDesktop(auth.agentId, auth.email);
        return NextResponse.json(
          { configured: true, sandboxId: "", state: "none", streamUrl: null },
          { status: 200 }
        );
      }
    }
  } catch (error) {
    if (error instanceof MissingE2BKeyError) {
      return NextResponse.json(
        { message: "VM desktops are not configured.", configured: false },
        { status: 503 }
      );
    }

    // The VM path reads the agent row first, so a database outage would
    // otherwise be reported as the VM refusing to start.
    if (isTransientDbError(error)) {
      console.error(`[api/agent/vm] "${action}" could not reach the database`);

      return NextResponse.json(
        {
          message:
            "Could not reach the database, so the VM was not touched. Try again.",
        },
        { status: 503 }
      );
    }

    console.error(`[api/agent/vm] "${action}" failed:`, error);

    return NextResponse.json(
      {
        message: "The VM desktop did not respond. Please try again.",
        error:
          process.env.NODE_ENV === "production"
            ? undefined
            : error instanceof Error
              ? error.message
              : String(error),
      },
      { status: 502 }
    );
  }
}
