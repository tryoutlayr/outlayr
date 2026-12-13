// Boots the production server, loads public pages in headless Chrome, and fails on a boot error:
// a page that never hydrates or shows an alert, an uncaught exception, a console error, or a chunk that fails to load.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

const PAGES = [
    { path: "/login", status: 200 },
    { path: "/boot-check-missing-page", status: 404 },
];
const TIMEOUT_MS = 20_000;
// Requests still in flight when the page settles get this long to finish, so a late failure isn't missed.
const SETTLE_MS = 5000;
const QUIET_MS = 300;
// A hung Chrome or server would otherwise hold the job until its CI timeout.
const WATCHDOG_MS = 120_000;
// react-dom tags each node it adopts with `__reactFiber$…`.
const HYDRATED = `[...document.body.querySelectorAll("*")].some((node) => Object.keys(node).some((key) => key.startsWith("__reactFiber$")))`;
// Route error boundaries render the crash page silently in production; it is the only alert a fresh page shows.
const ALERT = `document.querySelector('[role="alert"]')?.textContent ?? null`;

const convexUrl = process.env.VITE_CONVEX_URL;
if (!convexUrl) {
    throw new Error("Set VITE_CONVEX_URL to the placeholder Convex URL the build used.");
}
// Nobody runs that Convex, so failures that name its host are expected.
const convexHost = new URL(convexUrl).host;

type CdpParams = Record<string, unknown>;
interface CdpReply {
    error?: { message: string };
    id: number;
    result?: CdpParams;
}
type CdpEvent =
    | { method: "Fetch.requestPaused"; params: { requestId: string } }
    | { method: "Log.entryAdded"; params: { entry: { level: string; text: string; url?: string } } }
    | { method: "Network.loadingFailed"; params: { canceled?: boolean; errorText: string; requestId: string } }
    | { method: "Network.loadingFinished"; params: { requestId: string } }
    | { method: "Network.requestWillBeSent"; params: { request: { url: string }; requestId: string } }
    | { method: "Network.responseReceived"; params: { response: { status: number; url: string }; type: string } }
    | { method: "Page.loadEventFired" }
    | {
          method: "Runtime.consoleAPICalled";
          params: { args: { description?: string; value?: unknown }[]; type: string };
      }
    | {
          method: "Runtime.exceptionThrown";
          params: { exceptionDetails: { exception?: { description?: string }; text: string } };
      };

async function freePort() {
    const server = createServer().listen(0);
    await once(server, "listening");
    const address = server.address();
    server.close();
    if (typeof address !== "object" || !address) {
        throw new Error("Could not reserve a port.");
    }
    return address.port;
}

async function waitForLine(stream: Readable, pattern: RegExp, what: string) {
    let output = "";
    for await (const data of stream.iterator({ destroyOnReturn: false })) {
        output += String(data);
        const match = output.match(pattern);
        if (match) {
            return match;
        }
    }
    throw new Error(`${what} exited before it started:\n${output}`);
}

const port = await freePort();
const origin = `http://localhost:${port}`;
const server = spawn(process.execPath, [resolve(import.meta.dirname, "../.output/server/index.mjs")], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
});
const profile = mkdtempSync(join(tmpdir(), "boot-check-"));
const chrome = spawn(
    process.env.CHROME_PATH || "google-chrome",
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] }
);
for (const child of [server, chrome]) {
    // A binary that fails to spawn ends its streams, so waitForLine reports it; this only keeps Node from crashing.
    child.on("error", (error) => console.error(error.message));
}
let stopping: Promise<void> | undefined;
// The watchdog and the finally block can both get here; the first caller does the work.
const stopChildren = () =>
    (stopping ??= (async () => {
        server.kill();
        chrome.kill();
        // Chrome still holds the profile for a moment after the signal.
        await sleep(500);
        try {
            rmSync(profile, { force: true, recursive: true });
        } catch (error) {
            console.error(`Could not remove the Chrome profile: ${String(error)}`);
        }
    })());
const watchdog = setTimeout(() => {
    console.error(`The boot check took longer than ${WATCHDOG_MS / 1000}s.`);
    void stopChildren().finally(() => process.exit(1));
}, WATCHDOG_MS);

try {
    await waitForLine(server.stdout, /Listening on/, "The production server");
    const [, browserUrl = ""] = await waitForLine(chrome.stderr, /DevTools listening on (ws:\S+)/, "Chrome");
    const failures = await checkPages(browserUrl);
    if (failures.length > 0) {
        console.error(failures.join("\n"));
        process.exitCode = 1;
    }
} finally {
    clearTimeout(watchdog);
    await stopChildren();
}

async function checkPages(browserUrl: string) {
    const socket = new WebSocket(browserUrl);
    await once(socket, "open");
    let nextId = 0;
    const replies = new Map<number, PromiseWithResolvers<CdpReply>>();
    const listeners = new Set<(event: CdpEvent) => void>();
    socket.addEventListener("close", () => {
        for (const reply of replies.values()) {
            reply.reject(new Error("Chrome disconnected"));
        }
    });
    socket.addEventListener("message", ({ data }) => {
        const message: CdpReply | CdpEvent = JSON.parse(String(data));
        if ("id" in message) {
            if (typeof message.id === "number") {
                replies.get(message.id)?.resolve(message);
            }
            return;
        }
        for (const listener of listeners) {
            listener(message);
        }
    });
    const send = async <Result>(method: string, params: CdpParams = {}, sessionId?: string) => {
        if (socket.readyState !== WebSocket.OPEN) {
            throw new Error(`${method}: Chrome disconnected`);
        }
        nextId += 1;
        const id = nextId;
        const reply = Promise.withResolvers<CdpReply>();
        replies.set(id, reply);
        socket.send(JSON.stringify({ id, method, params, sessionId }));
        const { error, result } = await reply.promise.finally(() => replies.delete(id));
        if (error) {
            throw new Error(`${method}: ${error.message}`);
        }
        // CDP replies are JSON whose shape the protocol fixes per method.
        return result as Result;
    };

    const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send<{ sessionId: string }>("Target.attachToTarget", { flatten: true, targetId });
    const page = <Result>(method: string, params?: CdpParams) => send<Result>(method, params, sessionId);
    await Promise.all(["Log.enable", "Network.enable", "Page.enable", "Runtime.enable"].map((method) => page(method)));
    // Answer the session lookup as signed out, so the pages render without a backend behind the auth proxy.
    // A rejected fulfil leaves the lookup unanswered, so it counts as a failure rather than noise.
    const failures: string[] = [];
    listeners.add((event) => {
        if (event.method === "Fetch.requestPaused") {
            page("Fetch.fulfillRequest", {
                body: btoa("null"),
                requestId: event.params.requestId,
                responseCode: 200,
                responseHeaders: [{ name: "content-type", value: "application/json" }],
            }).catch((error: unknown) => failures.push(`could not answer the session lookup: ${String(error)}`));
        }
    });
    await page("Fetch.enable", { patterns: [{ urlPattern: `${origin}/api/auth/*` }] });

    for (const { path, status } of PAGES) {
        const url = origin + path;
        const problems: string[] = [];
        const requests = new Map<string, string>();
        const inFlight = new Set<string>();
        const expected = (text: string) => text.includes(convexHost);
        let documentStatus = 0;
        let loaded = false;
        const listener = (event: CdpEvent) => {
            switch (event.method) {
                case "Page.loadEventFired": {
                    // The blank tab's own load event can land here; only count it once this page's document arrived.
                    loaded = documentStatus !== 0;
                    break;
                }
                case "Runtime.exceptionThrown": {
                    const { exception, text } = event.params.exceptionDetails;
                    problems.push(`uncaught ${exception?.description ?? text}`);
                    break;
                }
                case "Runtime.consoleAPICalled": {
                    const { args, type } = event.params;
                    const text = args.map((arg) => arg.description ?? String(arg.value)).join(" ");
                    if ((type === "error" || type === "assert") && !expected(text)) {
                        problems.push(`console.${type}: ${text}`);
                    }
                    break;
                }
                case "Log.entryAdded": {
                    const { level, text, url: source = "" } = event.params.entry;
                    const ownStatus = source === url && status !== 200;
                    if (level === "error" && !ownStatus && !expected(text + source)) {
                        problems.push(`${text} ${source}`);
                    }
                    break;
                }
                case "Network.requestWillBeSent": {
                    requests.set(event.params.requestId, event.params.request.url);
                    if (event.params.request.url.startsWith(origin)) {
                        inFlight.add(event.params.requestId);
                    }
                    break;
                }
                case "Network.loadingFinished": {
                    inFlight.delete(event.params.requestId);
                    break;
                }
                case "Network.responseReceived": {
                    const { response, type } = event.params;
                    if (type === "Document" && response.url === url) {
                        documentStatus = response.status;
                    } else if (response.status >= 400 && response.url.startsWith(origin)) {
                        problems.push(`HTTP ${response.status} ${response.url}`);
                    }
                    break;
                }
                case "Network.loadingFailed": {
                    inFlight.delete(event.params.requestId);
                    const failedUrl = requests.get(event.params.requestId) ?? event.params.requestId;
                    if (!event.params.canceled && !expected(failedUrl)) {
                        problems.push(`${event.params.errorText} ${failedUrl}`);
                    }
                    break;
                }
                default: {
                    break;
                }
            }
        };
        listeners.add(listener);
        await page("Page.navigate", { url });

        const evaluate = async (expression: string) =>
            (await page<{ result: { value?: unknown } }>("Runtime.evaluate", { expression, returnByValue: true }))
                .result.value;
        let hydrated = false;
        for (
            const deadline = Date.now() + TIMEOUT_MS;
            !hydrated && socket.readyState === WebSocket.OPEN && Date.now() < deadline;
        ) {
            await sleep(250);
            // The execution context can be swapped mid-navigation, which rejects the probe until the next poll.
            hydrated = loaded && (await evaluate(HYDRATED).catch(() => false)) === true;
        }
        if (socket.readyState !== WebSocket.OPEN) {
            throw new Error("Chrome disconnected");
        }
        // Lazy chunks and effects that run after hydration get a moment to start, then until the network stays
        // quiet for QUIET_MS (at most SETTLE_MS) to finish or fail.
        await sleep(1500);
        let quietSince = Date.now();
        for (const deadline = Date.now() + SETTLE_MS; Date.now() < deadline;) {
            await sleep(100);
            if (inFlight.size > 0) {
                quietSince = Date.now();
            } else if (Date.now() - quietSince >= QUIET_MS) {
                break;
            }
        }
        listeners.delete(listener);
        for (const requestId of inFlight) {
            problems.push(`still loading after ${SETTLE_MS / 1000}s: ${requests.get(requestId)}`);
        }

        const alert = await evaluate(ALERT);
        if (typeof alert === "string") {
            problems.unshift(`shows an alert: ${alert}`);
        }
        if (documentStatus !== status) {
            problems.unshift(`expected HTTP ${status}, got ${documentStatus}`);
        }
        if (!hydrated) {
            problems.unshift(`never hydrated within ${TIMEOUT_MS / 1000}s`);
        }
        console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${path}`);
        failures.push(...problems.map((problem) => `${path}: ${problem}`));
    }
    socket.close();
    return failures;
}
