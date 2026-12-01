import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { eq } from "drizzle-orm";
import { authOptions } from "@/lib/auth";
import { db, users } from "@/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    // Insert the signed-in user; if the email is already taken, no row comes back.
    const [created] = await db
      .insert(users)
      .values({
        email,
        name: session.user?.name ?? null,
      })
      .onConflictDoNothing({ target: users.email })
      .returning();

    if (created) {
      return NextResponse.json(
        { message: "User created", user: created },
        { status: 201 }
      );
    }

    // Already existed -> hand the caller the stored row instead of nothing.
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    return NextResponse.json(
      { message: "User already exists", user: existing ?? null },
      { status: 200 }
    );
  } catch (error) {
    console.error("[api/user] failed to save user:", error);

    return NextResponse.json(
      {
        message: "Internal Server Error",
        // Surface the cause while developing; keep it quiet in production.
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
