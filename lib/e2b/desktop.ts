import "server-only";

import { createHmac } from "node:crypto";

import { Sandbox } from "@e2b/desktop";
import { and, eq } from "drizzle-orm";

import { AgentConfig, db } from "@/db";
import { withDbRetry } from "@/lib/db-retry";

/**
 * One persistent desktop per agent, on e2b.
 *
 * The sandbox id is stored on the agent and reused for its whole life. Pausing
 * takes a full memory snapshot, so resuming restores the running desktop
 * exactly as it was - including a browser that is still logged in to whatever
 * the user signed in to. Creating a fresh sandbox each time would silently
 * throw that away, which is the one thing this must never do.
 */

/** Idle time after which the desktop is paused. */
export const DESKTOP_IDLE_MS = 2 * 60 * 1000;

/**
 * How long the sandbox lives without a keep-alive.
 *
 * A backstop, not the primary mechanism: the browser pauses the desktop when
 * it goes idle, and this catches the case where the tab was closed instead.
 */
const SANDBOX_TIMEOUT_MS = DESKTOP_IDLE_MS;

export type DesktopState = "none" | "running" | "paused";

export type DesktopSession = {
  sandboxId: string;
  state: DesktopState;
  /** Present only while the desktop is running. */
  streamUrl: string | null;
};

export class MissingE2BKeyError extends Error {
  constructor() {
    super("E2B_API_KEY is not configured.");
    this.name = "MissingE2BKeyError";
  }
}

export const isDesktopConfigured = () => Boolean(process.env.E2B_API_KEY);

function assertConfigured() {
  if (!isDesktopConfigured()) throw new MissingE2BKeyError();
}

/** The agent row, scoped to its owner so an id alone grants nothing. */
async function loadAgent(agentId: string, userEmail: string) {
  // Retried: a stalled connection here would be reported as the VM failing,
  // when nothing has been asked of the VM yet.
  const [agent] = await withDbRetry(() =>
    db
      .select({
        id: AgentConfig.id,
        name: AgentConfig.name,
        vmSandboxId: AgentConfig.vmSandboxId,
      })
      .from(AgentConfig)
      .where(
        and(eq(AgentConfig.id, agentId), eq(AgentConfig.userEmail, userEmail))
      )
      .limit(1)
  );

  return agent ?? null;
}

/**
 * Viewer URLs we have already issued, by sandbox id.
 *
 * The URL carries a VNC password the SDK generates and keeps only in memory,
 * so a second process - or this one after a restart - cannot learn the
 * password a running viewer is already using. Caching the URL means a page
 * load reuses the existing viewer instead of restarting it, which would
 * disconnect anyone who has the desktop open in another tab.
 */
/** Where the password we set is recorded, inside the sandbox. */
const VNC_PASSWORD_MARKER = "/home/user/.orbit-vnc-password";
const VNC_PORT = 5900;
const NOVNC_PORT = 6080;

/**
 * The VNC password for a sandbox - the same one every time.
 *
 * The SDK generates a *random* password inside `stream.start()` and keeps it
 * only in memory, so every restart invalidated every URL already handed out:
 * a hot reload, a second server instance or a resume would leave an open
 * viewer showing "password check failed". Deriving it from the sandbox id
 * instead makes the URL reproducible from anywhere, at any time.
 *
 * Eight characters because that is all the RFB protocol carries; x11vnc
 * silently truncates anything longer, which would make a longer password
 * fail in a way that is very hard to see.
 */
function vncPasswordFor(sandboxId: string): string {
  const secret =
    process.env.VM_VNC_SECRET || process.env.E2B_API_KEY || "orbit-desktop";

  return createHmac("sha256", secret)
    .update(sandboxId)
    .digest("base64url")
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 8);
}

/**
 * The viewer URL, built directly rather than through `stream.getUrl()`.
 *
 * `getUrl` throws unless `start()` has run in *this* process, which makes it
 * useless for a URL that has to be reproducible from anywhere. The shape is
 * the same one the SDK builds.
 */
function viewerUrl(desktop: Sandbox, password: string): string {
  const url = new URL(`https://${desktop.getHost(NOVNC_PORT)}/vnc.html`);

  url.searchParams.set("autoconnect", "true");
  url.searchParams.set("resize", "scale");
  url.searchParams.set("password", password);

  return url.toString();
}

/** Whether both halves of the viewer are listening. */
async function viewerPortsUp(desktop: Sandbox): Promise<boolean> {
  try {
    const check = await desktop.commands.run(
      `netstat -tuln | grep -E ':(${VNC_PORT}|${NOVNC_PORT}) ' | wc -l`,
      { timeoutMs: 15_000 }
    );

    return Number(check.stdout.trim()) >= 2;
  } catch {
    return false;
  }
}

/**
 * Replaces x11vnc's password with ours and restarts just that process.
 *
 * noVNC is only a proxy - the password is checked by x11vnc, and x11vnc reads
 * the password file at startup, so writing the file is not enough on its own.
 * The X session is untouched, so open windows and signed-in sites survive.
 */
async function applyVncPassword(desktop: Sandbox, password: string) {
  await desktop.commands.run(
    [
      "mkdir -p ~/.vnc",
      `x11vnc -storepasswd ${password} ~/.vnc/passwd`,
      "pkill x11vnc || true",
      "sleep 1",
      `x11vnc -bg -display ${desktop.display} -forever -wait 50 -shared ` +
        `-rfbport ${VNC_PORT} -usepw 2>/tmp/x11vnc_stderr.log`,
      `printf '%s' '${password}' > ${VNC_PASSWORD_MARKER}`,
    ].join(" && "),
    { timeoutMs: 60_000 }
  );
}

/**
 * Makes sure the viewer is up with our password, and returns its URL.
 *
 * The URL is a pure function of the sandbox id, so it never has to be cached
 * and two server instances always produce the same one.
 */
async function startStream(
  desktop: Sandbox,
  { restart = false }: { restart?: boolean } = {}
): Promise<string> {
  const password = vncPasswordFor(desktop.sandboxId);
  const url = viewerUrl(desktop, password);

  if (!restart) {
    // Already serving with this exact password? Then leave it alone - the
    // whole point is not to disturb a viewer somebody has open.
    const marker = await desktop.files
      .read(VNC_PASSWORD_MARKER)
      .catch(() => "");

    if (marker.trim() === password && (await viewerPortsUp(desktop))) {
      return url;
    }
  }

  // `start` brings up noVNC (and x11vnc) using the paths and ports the image
  // expects. It throws "Stream is already running" on a resumed sandbox,
  // which is not a problem: the password is replaced below either way.
  await desktop.stream.start({ requireAuth: true }).catch(() => {});

  await applyVncPassword(desktop, password);
  await ensureNoVnc(desktop);

  return url;
}

/**
 * Starts the noVNC proxy if it is not listening.
 *
 * Needed because `stream.start()` refuses to run when x11vnc is already up,
 * and in that case it never gets as far as starting noVNC - a resumed
 * sandbox whose proxy died would otherwise have no viewer at all.
 */
async function ensureNoVnc(desktop: Sandbox) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const check = await desktop.commands
      .run(`netstat -tuln | grep ':${NOVNC_PORT} ' | wc -l`, { timeoutMs: 15_000 })
      .catch(() => null);

    if (check && Number(check.stdout.trim()) > 0) return;

    if (attempt === 0) {
      await desktop.commands.run(
        `cd /opt/noVNC/utils && ./novnc_proxy --vnc localhost:${VNC_PORT} ` +
          `--listen ${NOVNC_PORT} --web /opt/noVNC > /tmp/novnc.log 2>&1`,
        { background: true, timeoutMs: 0 }
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  console.warn("[e2b] noVNC did not come up");
}

/**
 * Whether a browser could actually load the viewer.
 *
 * Fetched exactly as the iframe will: no headers. A sandbox on private
 * traffic answers 403 here, which is the one failure the UI cannot explain
 * and the user cannot fix.
 */
async function isViewerReachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });

    return response.ok;
  } catch (error) {
    console.warn("[e2b] viewer reachability check failed:", error);
    // Inconclusive rather than refused - do not throw away a working sandbox
    // because one request timed out.
    return true;
  }
}

/** Records that the desktop was used, for the idle sweep and the UI. */
async function touch(agentId: string, sandboxId: string | null) {
  // Losing this write would orphan a real sandbox, so it is retried too.
  await withDbRetry(() =>
    db
      .update(AgentConfig)
      .set({ vmSandboxId: sandboxId, vmLastActiveAt: new Date() })
      .where(eq(AgentConfig.id, agentId))
  );
}

/**
 * The desktop's current state, without waking it.
 *
 * Deliberately uses the static lookup rather than connecting: connecting to a
 * paused sandbox resumes it, which would make merely opening the page start
 * a VM the user did not ask for.
 */
export async function getDesktopState(
  agentId: string,
  userEmail: string,
  { light = false }: { light?: boolean } = {}
): Promise<DesktopSession> {
  assertConfigured();

  const agent = await loadAgent(agentId, userEmail);
  if (!agent?.vmSandboxId) return { sandboxId: "", state: "none", streamUrl: null };

  try {
    const info = await Sandbox.getInfo(agent.vmSandboxId);

    if (info.state !== "running") {
      return { sandboxId: agent.vmSandboxId, state: "paused", streamUrl: null };
    }

    // Already running, so connecting resumes nothing - it only gives us a
    // handle to read the viewer URL from.
    const desktop = await Sandbox.connect(agent.vmSandboxId);

    /**
     * Light mode exists for polling.
     *
     * `startStream` reads a file and runs netstat *inside* the sandbox, which
     * is far too heavy to do every few seconds while the agent is working.
     * The viewer URL is a pure function of the sandbox id, so it can be built
     * without touching the sandbox at all - and whoever started the desktop
     * has already guaranteed the viewer is up with that password.
     */
    const streamUrl = light
      ? viewerUrl(desktop, vncPasswordFor(agent.vmSandboxId))
      : await startStream(desktop);

    return { sandboxId: agent.vmSandboxId, state: "running", streamUrl };
  } catch (error) {
    // Gone upstream (killed, or past its paused retention). Forget it so the
    // next start makes a new one instead of failing forever.
    console.warn("[e2b] stored sandbox is unusable, clearing it:", error);
    await touch(agent.id, null);

    return { sandboxId: "", state: "none", streamUrl: null };
  }
}

/**
 * Brings the agent's desktop up: resumes the stored sandbox, or creates one
 * the first time. Never creates a second sandbox for an agent that has one.
 */
export async function startDesktop(
  agentId: string,
  userEmail: string
): Promise<DesktopSession> {
  assertConfigured();

  const agent = await loadAgent(agentId, userEmail);
  if (!agent) throw new Error("Agent not found.");

  if (agent.vmSandboxId) {
    try {
      // Resumes the sandbox when it is paused, restoring its memory - this is
      // what keeps the user signed in to whatever they opened last time.
      const desktop = await Sandbox.connect(agent.vmSandboxId, {
        timeoutMs: SANDBOX_TIMEOUT_MS,
      });

      const streamUrl = await startStream(desktop, { restart: true });

      // A sandbox created before public traffic was requested answers 403 to
      // the iframe, and that cannot be changed after creation. Checking the
      // viewer is reachable turns a permanently broken desktop into one
      // replacement, instead of an error the user can do nothing about.
      if (await isViewerReachable(streamUrl)) {
        await touch(agent.id, agent.vmSandboxId);
        return { sandboxId: agent.vmSandboxId, state: "running", streamUrl };
      }

      console.warn(
        `[e2b] sandbox ${agent.vmSandboxId} cannot serve the viewer; replacing it`
      );

      await Sandbox.kill(agent.vmSandboxId).catch(() => {});
    } catch (error) {
      console.warn("[e2b] could not resume sandbox, creating a new one:", error);
    }
  }

  const desktop = await Sandbox.create({
    timeoutMs: SANDBOX_TIMEOUT_MS,
    // The backstop: if the browser never gets to pause it, e2b pauses rather
    // than kills it, so the desktop survives and can still be resumed.
    lifecycle: { onTimeout: "pause" },
    network: {
      /**
       * The viewer is an iframe, and an iframe cannot set headers.
       *
       * e2b now defaults new projects to private traffic, where every request
       * to a sandbox URL must carry an `e2b-traffic-access-token` header -
       * which a browser loading a page simply cannot do, so the desktop
       * answers "Missing traffic access token" instead of rendering.
       *
       * Proxying it through this app is not an option either: VNC needs a
       * WebSocket, and route handlers do not proxy those.
       *
       * So the sandbox is opened to public traffic, and the VNC password in
       * the stream URL becomes the thing protecting it. That password is
       * random per session and the URL is only ever handed to the signed-in
       * owner - but anyone who obtains the URL can drive the desktop, so it
       * must not be pasted anywhere shared.
       *
       * Only settable at creation: `updateNetwork` cannot change it, so a
       * sandbox made before this existed has to be replaced.
       */
      allowPublicTraffic: true,
    },
    metadata: { agentId: agent.id, agentName: agent.name },
  });

  const streamUrl = await startStream(desktop);
  await touch(agent.id, desktop.sandboxId);

  return { sandboxId: desktop.sandboxId, state: "running", streamUrl };
}

/**
 * A running desktop handle for the agent to work with.
 *
 * Starts or resumes it as needed, so a tool call never has to care whether
 * the user had the VM open. Returns the sandbox itself rather than a session
 * summary, because the browser layer needs to run commands on it.
 */
export async function connectRunningDesktop(
  agentId: string,
  userEmail: string
): Promise<Sandbox> {
  assertConfigured();

  // Goes through the normal start path so the stored sandbox is reused, the
  // viewer is live for the user to watch, and an unusable sandbox is healed.
  const session = await startDesktop(agentId, userEmail);

  return Sandbox.connect(session.sandboxId, { timeoutMs: SANDBOX_TIMEOUT_MS });
}

/**
 * Pauses the desktop, keeping its memory.
 *
 * `keepMemory` is left at its default on purpose: a filesystem-only snapshot
 * would cold-boot on resume and lose every open window and browser session.
 */
export async function pauseDesktop(
  agentId: string,
  userEmail: string
): Promise<DesktopSession> {
  assertConfigured();

  const agent = await loadAgent(agentId, userEmail);
  if (!agent?.vmSandboxId) return { sandboxId: "", state: "none", streamUrl: null };


  try {
    await Sandbox.pause(agent.vmSandboxId);
  } catch (error) {
    // Already paused, or busy being snapshotted - either way it is not running.
    console.warn("[e2b] pause did not apply:", error);
  }

  await touch(agent.id, agent.vmSandboxId);

  return { sandboxId: agent.vmSandboxId, state: "paused", streamUrl: null };
}

/** Pushes the sandbox's own timeout out while the user is working in it. */
export async function keepDesktopAlive(agentId: string, userEmail: string) {
  assertConfigured();

  const agent = await loadAgent(agentId, userEmail);
  if (!agent?.vmSandboxId) return false;

  try {
    await Sandbox.setTimeout(agent.vmSandboxId, SANDBOX_TIMEOUT_MS);
    await touch(agent.id, agent.vmSandboxId);
    return true;
  } catch (error) {
    console.warn("[e2b] keep-alive failed:", error);
    return false;
  }
}

/**
 * Ends the session for good.
 *
 * Separate from pausing because it is destructive: the sandbox is killed and
 * its state, including any signed-in sessions, is gone.
 */
export async function endDesktop(agentId: string, userEmail: string) {
  assertConfigured();

  const agent = await loadAgent(agentId, userEmail);
  if (!agent?.vmSandboxId) return;


  try {
    await Sandbox.kill(agent.vmSandboxId);
  } catch (error) {
    console.warn("[e2b] kill failed:", error);
  }

  await touch(agent.id, null);
}
