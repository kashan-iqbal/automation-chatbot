"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import axios from "axios";

/**
 * Makes sure a signed-in visitor has a row in the database.
 *
 * Renders nothing. It lives as its own component so the pages that need it
 * can stay server components.
 */
export function UserSync() {
  const { data } = useSession();

  // Strict Mode runs effects twice in dev; only sync a given email once.
  const syncedEmail = useRef<string | null>(null);

  useEffect(() => {
    const email = data?.user?.email;
    if (!email || syncedEmail.current === email) return;
    syncedEmail.current = email;

    void (async () => {
      try {
        await axios.get("/api/user");
      } catch (error) {
        // Allow a retry on the next render.
        syncedEmail.current = null;
        console.error("Failed to sync the signed-in user:", error);
      }
    })();
  }, [data]);

  return null;
}

export default UserSync;
