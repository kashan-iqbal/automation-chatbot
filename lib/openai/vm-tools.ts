import "server-only";

import { tool } from "@openai/agents";
import { z } from "zod";

import type { Sandbox } from "@e2b/desktop";

import { connectRunningDesktop, isDesktopConfigured } from "@/lib/e2b/desktop";
import {
  ensureBrowser,
  evaluate,
  openUrl,
  readPage,
  type PageSnapshot,
} from "@/lib/e2b/browser";
import type { AgentTools } from "@/lib/openai/openai-sdk";

/**
 * The VM desktop, as tools the agent can call.
 *
 * These exist for the jobs connected apps cannot do: anything that lives on a
 * website with no integration. The browser they drive is the one shown in the
 * VM Desktop panel, so the user can watch the work happen and can rescue it
 * by signing in when a site demands it.
 *
 * Nothing here ever types a credential. When a page wants a login the tool
 * says so and stops, and the agent asks the user to do it by hand - which is
 * both safer and the only honest option, since the agent has no password.
 */

/** Tracks whether a run has already been told to wait for a human login. */
export type VmToolState = {
  /** Set when a page could not be read because it wants a sign-in. */
  loginRequiredFor: string | null;
  /** Pages the agent actually opened, for the run log. */
  visited: string[];
};

const described = (snapshot: PageSnapshot) => ({
  url: snapshot.url,
  title: snapshot.title,
  needs_login: snapshot.needsLogin,
  page_text: snapshot.text || "(the page had no readable text)",
});

/**
 * Builds the tool set for one run.
 *
 * The sandbox is connected lazily on the first call: most conversations never
 * touch the VM, and starting one costs ~10 seconds and real money.
 */
export function createVmTools({
  agentId,
  userEmail,
  state,
}: {
  agentId: string;
  userEmail: string;
  state: VmToolState;
}): AgentTools {
  if (!isDesktopConfigured()) return [];

  let desktop: Sandbox | null = null;

  const desktopFor = async () => {
    if (!desktop) {
      desktop = await connectRunningDesktop(agentId, userEmail);
      await ensureBrowser(desktop);
    }

    return desktop;
  };

  const remember = (snapshot: PageSnapshot) => {
    if (snapshot.url && !state.visited.includes(snapshot.url)) {
      state.visited.push(snapshot.url);
    }

    state.loginRequiredFor = snapshot.needsLogin ? snapshot.url : null;
  };

  const browse = tool({
    name: "vm_browse",
    description:
      "Open a web page in the agent's VM desktop browser and read its text. " +
      "Use this when no connected app can do the job - for example reading a " +
      "news site, a public page, or any site without an integration. Returns " +
      "the page title and visible text.",
    parameters: z.object({
      url: z
        .string()
        .describe("Full URL to open, including https://"),
    }),
    async execute({ url }) {
      try {
        const snapshot = await openUrl(await desktopFor(), url);
        remember(snapshot);

        if (snapshot.needsLogin) {
          return {
            ...described(snapshot),
            instruction:
              "This page is asking for a sign-in. You cannot sign in - you " +
              "have no credentials and must never ask for any. Tell the user " +
              "to open the VM Desktop and log in themselves, then say you " +
              "will continue once they confirm.",
          };
        }

        return described(snapshot);
      } catch (error) {
        return {
          error: `Could not open the page: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    },
  });

  const readCurrent = tool({
    name: "vm_read_page",
    description:
      "Read the page currently open in the VM desktop browser. Use this after " +
      "the user says they have signed in, or to re-check a page that changed.",
    parameters: z.object({}),
    async execute() {
      try {
        const snapshot = await readPage(await desktopFor());
        remember(snapshot);
        return described(snapshot);
      } catch (error) {
        return {
          error: `Could not read the page: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    },
  });

  const click = tool({
    name: "vm_click_link",
    description:
      "Click a link or button in the VM desktop browser by its visible text, " +
      "then read the resulting page. Use it to follow a headline or open a " +
      "section. Never use it on anything that submits credentials.",
    parameters: z.object({
      text: z
        .string()
        .describe("Visible text of the link or button, or a distinctive part of it"),
    }),
    async execute({ text }) {
      try {
        const target = await desktopFor();
        const needle = JSON.stringify(text.toLowerCase());

        const clicked = await evaluate<boolean>(
          target,
          `(() => {
            const needle = ${needle};
            const nodes = Array.from(
              document.querySelectorAll('a, button, [role="link"], [role="button"]')
            );
            const hit = nodes.find((node) =>
              (node.innerText || node.textContent || "").toLowerCase().includes(needle)
            );
            if (!hit) return false;
            hit.click();
            return true;
          })()`
        );

        if (!clicked) {
          return { clicked: false, error: `Nothing on the page matched "${text}".` };
        }

        // Let the click navigate or render before reading.
        await new Promise((resolve) => setTimeout(resolve, 3500));

        const snapshot = await readPage(target);
        remember(snapshot);

        return { clicked: true, ...described(snapshot) };
      } catch (error) {
        return {
          error: `Could not click: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    },
  });

  return [browse, readCurrent, click] as AgentTools;
}

/** A fresh state object for one run. */
export const newVmToolState = (): VmToolState => ({
  loginRequiredFor: null,
  visited: [],
});
