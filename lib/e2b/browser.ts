import "server-only";

import type { Sandbox } from "@e2b/desktop";

/**
 * Driving the VM's browser.
 *
 * Chrome runs on the visible desktop with remote debugging on, and this talks
 * to it over CDP. That matters: it is the *same* window the user sees in the
 * VM Desktop, so when a site asks for a login the user can sign in by hand and
 * the agent immediately reads the signed-in page. A separate headless browser
 * would have its own cookie jar and could never be rescued that way.
 *
 * The CDP client is written in plain Python with no third-party packages, so
 * nothing has to be installed into the sandbox before it can be used.
 */

const DEBUG_PORT = 9222;
const PROFILE_DIR = "/home/user/.chrome-orbit";
const CDP_SCRIPT_PATH = "/home/user/orbit-cdp.py";

/** How much page text is handed to the model. */
export const MAX_PAGE_TEXT = 6000;

/**
 * A minimal CDP client: HTTP to find the tab, then a hand-rolled WebSocket
 * frame to run one expression. Verified against Chrome 158 in the e2b desktop
 * image - `pip install` is avoided because it needs the network and adds a
 * failure mode on every single call.
 */
const CDP_SCRIPT = String.raw`
import base64, json, os, socket, struct, sys, time, urllib.request

PORT = 9222

def tab():
    for _ in range(3):
        try:
            tabs = json.load(urllib.request.urlopen("http://localhost:%d/json" % PORT, timeout=10))
            pages = [t for t in tabs if t.get("type") == "page"]
            if pages:
                return pages[0]
        except Exception:
            pass
        time.sleep(1)
    raise SystemExit("no page target")

def ws_connect(url):
    rest = url[5:]
    hostport, path = rest.split("/", 1)
    host, port = hostport.split(":")
    s = socket.create_connection((host, int(port)), timeout=30)
    key = base64.b64encode(os.urandom(16)).decode()
    s.sendall((
        "GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\n"
        "Connection: Upgrade\r\nSec-WebSocket-Key: %s\r\n"
        "Sec-WebSocket-Version: 13\r\n\r\n" % (path, hostport, key)
    ).encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = s.recv(4096)
        if not chunk:
            raise SystemExit("handshake failed")
        buf += chunk
    return s

def ws_send(s, payload):
    data = payload.encode()
    mask = os.urandom(4)
    header = bytearray([0x81])
    n = len(data)
    if n < 126:
        header.append(0x80 | n)
    elif n < 65536:
        header.append(0x80 | 126); header += struct.pack(">H", n)
    else:
        header.append(0x80 | 127); header += struct.pack(">Q", n)
    header += mask
    s.sendall(bytes(header) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

def ws_recv(s):
    def readn(n):
        out = b""
        while len(out) < n:
            chunk = s.recv(n - len(out))
            if not chunk:
                raise SystemExit("connection closed")
            out += chunk
        return out
    while True:
        head = readn(2)
        length = head[1] & 127
        if length == 126:
            length = struct.unpack(">H", readn(2))[0]
        elif length == 127:
            length = struct.unpack(">Q", readn(8))[0]
        payload = readn(length)
        if head[0] & 0x0F == 1:
            return payload.decode("utf-8", "replace")

expression = sys.stdin.read()
page = tab()
sock = ws_connect(page["webSocketDebuggerUrl"])
ws_send(sock, json.dumps({
    "id": 1,
    "method": "Runtime.evaluate",
    "params": {"expression": expression, "returnByValue": True, "awaitPromise": True},
}))

while True:
    message = json.loads(ws_recv(sock))
    if message.get("id") != 1:
        continue
    result = message.get("result", {})
    if "exceptionDetails" in result:
        print(json.dumps({"error": str(result["exceptionDetails"].get("text", "evaluation failed"))}))
    else:
        print(json.dumps({"value": result.get("result", {}).get("value")}))
    break
`.trim();

export type PageSnapshot = {
  url: string;
  title: string;
  text: string;
  /** The page is asking for a sign-in the agent cannot complete. */
  needsLogin: boolean;
};

/** Phrases that mean "a human has to sign in here". */
const LOGIN_HINTS = [
  "sign in",
  "log in",
  "login",
  "sign up",
  "create account",
  "enter your password",
  "forgot password",
  "two-factor",
  "verify it's you",
  "verify your identity",
  "continue with google",
  "captcha",
  "i'm not a robot",
];

/**
 * Whether this page is a wall rather than content.
 *
 * Deliberately conservative: a login hint alone is not enough, because most
 * sites have a "Sign in" link in the corner of perfectly readable pages. It
 * only counts when there is barely any content behind it.
 */
export function looksLikeLoginWall(title: string, text: string): boolean {
  const haystack = `${title}\n${text}`.toLowerCase();
  const hints = LOGIN_HINTS.filter((hint) => haystack.includes(hint)).length;

  if (hints === 0) return false;

  // A real article has far more text than a sign-in form.
  const words = text.trim().split(/\s+/).length;

  return words < 220 || (hints >= 3 && words < 600);
}

const escapeForPython = (value: string) => value;

/**
 * Runs one JavaScript expression in the page and returns its value.
 *
 * The expression is piped in on stdin rather than embedded in the command, so
 * quotes and newlines in it cannot break out into the shell.
 */
export async function evaluate<T = unknown>(
  desktop: Sandbox,
  expression: string,
  timeoutMs = 60_000
): Promise<T | null> {
  const result = await desktop.commands.run(
    `python3 ${CDP_SCRIPT_PATH} <<'ORBIT_EOF'\n${escapeForPython(expression)}\nORBIT_EOF`,
    { timeoutMs }
  );

  const raw = result.stdout.trim();
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as { value?: T; error?: string };
    if (parsed.error) {
      console.warn("[vm-browser] evaluation error:", parsed.error);
      return null;
    }

    return parsed.value ?? null;
  } catch {
    console.warn("[vm-browser] could not parse CDP output:", raw.slice(0, 200));
    return null;
  }
}

/** Whether Chrome is already listening for debugging connections. */
async function isBrowserUp(desktop: Sandbox): Promise<boolean> {
  try {
    const probe = await desktop.commands.run(
      `curl -s -m 5 http://localhost:${DEBUG_PORT}/json/version | head -c 40`,
      { timeoutMs: 15_000 }
    );

    return probe.stdout.includes("Browser");
  } catch {
    return false;
  }
}

/**
 * Makes sure Chrome is running on the desktop with debugging enabled.
 *
 * Safe to call repeatedly: it starts nothing when a browser is already up,
 * which is the common case once a sandbox has been resumed.
 */
export async function ensureBrowser(desktop: Sandbox): Promise<void> {
  // Written every time: cheap, and it survives a sandbox that was created
  // before this script existed.
  await desktop.files.write(CDP_SCRIPT_PATH, CDP_SCRIPT);

  if (await isBrowserUp(desktop)) return;

  await desktop.commands.run(
    `google-chrome --remote-debugging-port=${DEBUG_PORT} --no-first-run ` +
      `--no-default-browser-check --disable-gpu --start-maximized ` +
      `--user-data-dir=${PROFILE_DIR} about:blank > /tmp/orbit-chrome.log 2>&1 &`,
    { background: true }
  );

  // Chrome needs a moment before the debugging port answers.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (await isBrowserUp(desktop)) return;
  }

  throw new Error("Chrome did not start inside the VM.");
}

/** Reads whatever the visible tab is showing. */
export async function readPage(desktop: Sandbox): Promise<PageSnapshot> {
  const snapshot = await evaluate<{ url: string; title: string; text: string }>(
    desktop,
    `(() => ({
      url: location.href,
      title: document.title || "",
      text: (document.body ? document.body.innerText : "").slice(0, ${MAX_PAGE_TEXT}),
    }))()`
  );

  const url = snapshot?.url ?? "";
  const title = snapshot?.title ?? "";
  const text = (snapshot?.text ?? "").replace(/\n{3,}/g, "\n\n").trim();

  return { url, title, text, needsLogin: looksLikeLoginWall(title, text) };
}

/** Navigates the visible tab and waits for the new page to settle. */
export async function openUrl(
  desktop: Sandbox,
  url: string
): Promise<PageSnapshot> {
  await ensureBrowser(desktop);

  const target = JSON.stringify(url);
  await evaluate(desktop, `(() => { location.href = ${target}; return "ok"; })()`);

  // Give the navigation time to land, then wait for the document to finish.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const ready = await evaluate<string>(
      desktop,
      `(() => document.readyState + "|" + location.href)()`
    );

    if (typeof ready === "string" && ready.startsWith("complete")) break;
  }

  return readPage(desktop);
}
