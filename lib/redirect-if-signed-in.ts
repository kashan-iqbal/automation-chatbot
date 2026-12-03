import "server-only";

import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";

/**
 * Sends an already-signed-in visitor straight to their workspace.
 *
 * Checked on the server, before anything renders, so the login screen never
 * flashes up for somebody who is already signed in - and so the back button
 * after signing in does not land them on a "Continue with Google" page that
 * would only sign them into the account they are already using.
 */
export async function redirectIfSignedIn(destination = "/workspace") {
  const session = await getServerSession(authOptions);

  if (session?.user?.email) {
    redirect(destination);
  }
}
