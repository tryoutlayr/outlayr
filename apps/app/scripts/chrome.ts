// Headless Chrome over the DevTools protocol, shared by the boot check and the feature driver.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

const START_MS = 30_000;
const STOP_MS = 3000;
// react-dom tags each node it adopts with `__reactFiber$…`.
export const HYDRATED = `[...document.body.querySelectorAll("*")].some((node) => Object.keys(node).some((key) => key.startsWith("__reactFiber$")))`;
// Route error boundaries render the crash page silently in production; it is the only alert a fresh page shows.
// UI SDK's live region for toasts also has the role, from the first toast on, and is skipped.
export const ALERT = `document.querySelector('[role="alert"]:not([data-ui-sdk-announcer])')?.textContent ?? null`;

type CdpParams = Record<string, unknown>;
interface CdpReply {
    error?: { message: string };
    id: number;
    result?: CdpParams;
}
export type CdpEvent =
    | { method: "Fetch.requestPaused"; params: { requestId: string } }
    | { method: "Log.entryAdded"; params: { entry: { level: string; text: string; url?: string } } }
    | { method: "Network.loadingFailed"; params: { canceled?: boolean; errorText: string; requestId: string } }
    | { method: "Network.loadingFinished"; params: { requestId: string } }
    | {
          method: "Network.requestWillBeSent";
          params: { request: { method: string; url: string }; requestId: string; type?: string };
      }
    | { method: "Network.responseReceived"; params: { response: { status: number; url: string }; type: string } }
    | { method: "Network.webSocketCreated"; params: { requestId: string; url: string } }
    | { method: "Network.webSocketFrameSent"; params: { requestId: string; response: { payloadData: string } } }
    | { method: "Page.loadEventFired" }
    | {
          method: "Runtime.consoleAPICalled";
          params: { args: { description?: string; value?: unknown }[]; type: string };
      }
    | {
          method: "Runtime.exceptionThrown";
          params: { exceptionDetails: { exception?: { description?: string }; text: string } };
      };

export async function freePort() {
    const server = createServer().listen(0);
    await once(server, "listening");
    const address = server.address();
    server.close();
    if (typeof address !== "object" || !address) {
        throw new Error("Could not reserve a port.");
    }
    return address.port;
}

export async function waitForLine(stream: Readable, pattern: RegExp, what: string) {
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

// agent-browser keeps Chrome for Testing in a versioned folder; the newest one wins.
const chromePath = () => {
    if (process.env.CHROME_PATH) {
        return process.env.CHROME_PATH;
    }
    const browsers = join(homedir(), ".agent-browser", "browsers");
    const installed = existsSync(browsers)
        ? readdirSync(browsers)
              .filter((name) => name.startsWith("chrome-"))
              .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }))
              .map((name) => join(browsers, name, "chrome"))
              .filter((path) => existsSync(path))
        : [];
    return installed.at(-1) ?? "google-chrome";
};

const running = new Set<() => Promise<void>>();
/** Stops every Chrome this process launched, including one still starting, so a signal or watchdog leaks none. */
export const stopChrome = () => Promise.all([...running].map((stop) => stop()));

/** Starts headless Chrome; `stop` kills it and removes its profile, and is safe to call twice. */
export async function launchChrome(args: readonly string[] = []) {
    const profile = mkdtempSync(join(tmpdir(), "outlayr-chrome-"));
    const chrome = spawn(
        chromePath(),
        ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", ...args],
        { stdio: ["ignore", "ignore", "pipe"] }
    );
    // A binary that fails to spawn ends its streams, so waitForLine reports it; this only keeps Node from crashing.
    chrome.on("error", (error) => console.error(error.message));
    const alive = () => chrome.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null;
    const exited = new Promise((resolve) => {
        chrome.once("exit", resolve);
    });
    let stopping: Promise<void> | undefined;
    const stop = () =>
        (stopping ??= (async () => {
            running.delete(stop);
            if (alive()) {
                chrome.kill();
                await Promise.race([exited, sleep(STOP_MS)]);
            }
            if (alive()) {
                chrome.kill("SIGKILL");
                await exited;
            }
            try {
                // Chrome's helpers can still hold the profile for a moment after the browser exits.
                rmSync(profile, { force: true, maxRetries: 5, recursive: true });
            } catch (error) {
                console.error(`Could not remove the Chrome profile: ${String(error)}`);
            }
        })());
    running.add(stop);
    // Killing a Chrome that never says where it listens ends its stderr, so waitForLine gives up too.
    const timer = setTimeout(() => chrome.kill(), START_MS);
    const [, browserUrl = ""] = await waitForLine(chrome.stderr, /DevTools listening on (ws:\S+)/, "Chrome")
        .catch(async (error: unknown) => {
            await stop();
            throw error;
        })
        .finally(() => clearTimeout(timer));
    return { browserUrl, stop };
}

/** Opens a tab and returns a typed handle on it: `page` sends a command to it, `listen` sees every event. */
export async function openTab(browserUrl: string) {
    const socket = new WebSocket(browserUrl);
    // A WebSocket is an EventTarget, so `once` would never hear its error.
    await new Promise<boolean>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(true), { once: true });
        socket.addEventListener("error", () => reject(new Error(`Could not reach Chrome at ${browserUrl}`)), {
            once: true,
        });
    });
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
    const evaluate = async (expression: string) =>
        (await page<{ result: { value?: unknown } }>("Runtime.evaluate", { expression, returnByValue: true })).result
            .value;
    const listen = (listener: (event: CdpEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };
    const connected = () => socket.readyState === WebSocket.OPEN;
    return { close: () => socket.close(), connected, evaluate, listen, page };
}

export type Tab = Awaited<ReturnType<typeof openTab>>;

/** Collects uncaught exceptions, console errors and failed requests while a page is watched. */
export function watchPage(
    tab: Tab,
    {
        errorStatus = false,
        expected = () => false,
        origin,
        url,
    }: { errorStatus?: boolean; expected?: (text: string) => boolean; origin: string; url: string }
) {
    const problems: string[] = [];
    const requests = new Map<string, { type: string; url: string }>();
    const inFlight = new Set<string>();
    let documentStatus = 0;
    let loaded = false;
    const stop = tab.listen((event) => {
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
                // A page served with an error status logs its own load as a failed resource.
                const ownStatus = errorStatus && source === url;
                if (level === "error" && !ownStatus && !expected(`${text} ${source}`)) {
                    problems.push(`${text} ${source}`);
                }
                break;
            }
            case "Network.requestWillBeSent": {
                requests.set(event.params.requestId, { type: event.params.type ?? "", url: event.params.request.url });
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
                const failedUrl = requests.get(event.params.requestId)?.url ?? event.params.requestId;
                if (!event.params.canceled && !expected(failedUrl)) {
                    problems.push(`${event.params.errorText} ${failedUrl}`);
                }
                break;
            }
            default: {
                break;
            }
        }
    });
    return {
        documentStatus: () => documentStatus,
        inFlight,
        loaded: () => loaded,
        problems,
        requests,
        stop,
    };
}

export type PageWatch = ReturnType<typeof watchPage>;

/** Polls until React has hydrated the page; answers the page's own clock at that moment, or null on timeout. */
export async function waitForHydration(tab: Tab, watch: PageWatch, timeoutMs: number, pollMs = 250) {
    for (const deadline = Date.now() + timeoutMs; tab.connected() && Date.now() < deadline;) {
        await sleep(pollMs);
        // The execution context can be swapped mid-navigation, which rejects the probe until the next poll.
        const at = watch.loaded()
            ? await tab.evaluate(`(${HYDRATED}) ? Math.round(performance.now()) : null`).catch(() => null)
            : null;
        if (typeof at === "number") {
            return at;
        }
    }
    if (!tab.connected()) {
        throw new Error("Chrome disconnected");
    }
    return null;
}

/** Waits until no same-origin request has been open for `quietMs`, at most `settleMs`; answers what is still open. */
export async function settle(watch: PageWatch, { quietMs, settleMs }: { quietMs: number; settleMs: number }) {
    let quietSince = Date.now();
    for (const deadline = Date.now() + settleMs; Date.now() < deadline;) {
        await sleep(100);
        if (watch.inFlight.size > 0) {
            quietSince = Date.now();
        } else if (Date.now() - quietSince >= quietMs) {
            break;
        }
    }
    return [...watch.inFlight].map((requestId) => watch.requests.get(requestId) ?? { type: "", url: requestId });
}
