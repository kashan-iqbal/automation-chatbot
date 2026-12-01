import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { eq } from "drizzle-orm";

import { Tools, db } from "@/db";
import { authOptions } from "@/lib/auth";
import {
  ComposioPermissionError,
  connectToolkit,
  deleteSession,
  disconnectToolkit,
  isComposioConfigured,
  listActiveToolkitSlugs,
} from "@/lib/composio/composio";
import { removeToolkitFromAgents, syncToolkits } from "@/lib/agent-tools";

export const dynamic = "force-dynamic";

/**
 * Which toolkits the signed-in user has authorized.
 *
 * The client polls this after the OAuth window opens, so the Connect button
 * can flip to "Connected" without a page reload. Each poll also mirrors the
 * live connection set onto every agent, so the database cannot drift out of
 * step with Composio.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  if (!isComposioConfigured()) {
    return NextResponse.json(
      { connectedTools: [], catalog: [] },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const connectedTools = await listActiveToolkitSlugs(email);

  // Mirror the live connection set onto every agent. This is the poll the
  // Connect button runs, so it is also the moment an authorization that
  // completed outside the app gets picked up - nothing is recorded when the
  // OAuth link is merely issued, and an abandoned one records nothing at all.
  const staleSessions = await syncToolkits(email, connectedTools);
  await Promise.all(staleSessions.map((id) => deleteSession(id)));

  const catalog = await db
    .select({
      slug: Tools.slug,
      name: Tools.name,
      description: Tools.description,
      category: Tools.category,
    })
    .from(Tools)
    .where(eq(Tools.isActive, true));

  return NextResponse.json(
    { connectedTools, catalog },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

/**
 * Begin connecting one toolkit.
 *
 * Body: { toolkit: "gmail" }
 * Returns the Composio redirect URL for the user to complete OAuth.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  if (!isComposioConfigured()) {
    return NextResponse.json(
      { message: "Tool connections are not configured." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { toolkit } = (body ?? {}) as { toolkit?: unknown };
  const slug = typeof toolkit === "string" ? toolkit.trim().toLowerCase() : "";

  if (!slug) {
    return NextResponse.json(
      { message: "A toolkit slug is required.", field: "toolkit" },
      { status: 400 }
    );
  }

  // Only slugs the product actually offers - never an arbitrary string from
  // the client, which would let a caller probe or create connections for
  // toolkits this app does not support.
  const [known] = await db
    .select({ slug: Tools.slug })
    .from(Tools)
    .where(eq(Tools.slug, slug))
    .limit(1);

  if (!known) {
    return NextResponse.json(
      { message: `Unknown tool "${slug}".`, field: "toolkit" },
      { status: 400 }
    );
  }

  try {
    const result = await connectToolkit(email, slug);

    // An already-active toolkit needs no OAuth round trip, so record it now.
    // Everything else is recorded by GET once the connection goes live.
    if (result.alreadyConnected) {
      await syncToolkits(email, await listActiveToolkitSlugs(email));
    }

    return NextResponse.json(
      {
        toolkit: slug,
        redirectUrl: result.redirectUrl,
        connectionId: result.connectionId,
        alreadyConnected: result.alreadyConnected,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof ComposioPermissionError) {
      console.error("[api/tools/connect] Composio key is missing a scope:", error.detail);

      return NextResponse.json(
        {
          message:
            "This Composio API key cannot create connections. Grant it write access and try again.",
          detail: error.detail,
        },
        { status: 503 }
      );
    }

    console.error("[api/tools/connect] failed to start connection:", error);

    return NextResponse.json(
      {
        message: "Could not start the connection. Please try again.",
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

/**
 * Disconnect a toolkit.
 *
 * Body: { toolkit: "gmail" }
 *
 * Deletes the user's connected accounts for it, strips the slug from every
 * agent's allowlist, and drops the stored Composio sessions so the next
 * message rebuilds one from what is still connected.
 */
export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  if (!isComposioConfigured()) {
    return NextResponse.json(
      { message: "Tool connections are not configured." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const { toolkit } = (body ?? {}) as { toolkit?: unknown };
  const slug = typeof toolkit === "string" ? toolkit.trim().toLowerCase() : "";

  if (!slug) {
    return NextResponse.json(
      { message: "A toolkit slug is required.", field: "toolkit" },
      { status: 400 }
    );
  }

  try {
    // Upstream first: if this fails the toolkit is still usable, and the
    // local state should keep saying so.
    const removed = await disconnectToolkit(email, slug);

    const staleSessions = await removeToolkitFromAgents(email, slug);
    await Promise.all(staleSessions.map((id) => deleteSession(id)));

    const connectedTools = await listActiveToolkitSlugs(email);

    return NextResponse.json(
      { toolkit: slug, removedAccounts: removed, connectedTools },
      { status: 200 }
    );
  } catch (error) {
    console.error("[api/tools/connect] failed to disconnect:", error);

    return NextResponse.json(
      {
        message: "Could not disconnect the tool. Please try again.",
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
