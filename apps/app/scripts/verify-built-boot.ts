// Boots the production server, loads public pages in headless Chrome, and fails on a boot error:
// a page that never hydrates or shows an alert, an uncaught exception, a console error, or a chunk that fails to load.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { ALERT, freePort, launchChrome, openTab, settle, waitForHydration, waitForLine, watchPage } from "./chrome";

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

const convexUrl = process.env.VITE_CONVEX_URL;
if (!convexUrl) {
    throw new Error("Set VITE_CONVEX_URL to the placeholder Convex URL the build used.");
}
// Nobody runs that Convex, so failures that name its host are expected.
const convexHost = new URL(convexUrl).host;

const port = await freePort();
const origin = `http://localhost:${port}`;
const server = spawn(process.execPath, [resolve(import.meta.dirname, "../.output/server/index.mjs")], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
});
// A server that fails to spawn ends its streams, so waitForLine reports it; this only keeps Node from crashing.
server.on("error", (error) => console.error(error.message));
let chrome: Awaited<ReturnType<typeof launchChrome>> | undefined;
let stopping: Promise<void> | undefined;
// The watchdog and the finally block can both get here; the first caller does the work.
const stopChildren = () =>
    (stopping ??= (async () => {
        server.kill();
        await chrome?.stop();
    })());
const watchdog = setTimeout(() => {
    console.error(`The boot check took longer than ${WATCHDOG_MS / 1000}s.`);
    void stopChildren().finally(() => process.exit(1));
}, WATCHDOG_MS);

try {
    await waitForLine(server.stdout, /Listening on/, "The production server");
    chrome = await launchChrome(["about:blank"]);
    const failures = await checkPages(chrome.browserUrl);
    if (failures.length > 0) {
        console.error(failures.join("\n"));
        process.exitCode = 1;
    }
} finally {
    clearTimeout(watchdog);
    await stopChildren();
}

async function checkPages(browserUrl: string) {
    const tab = await openTab(browserUrl);
    // Answer the session lookup as signed out, so the pages render without a backend behind the auth proxy.
    // A rejected fulfil leaves the lookup unanswered, so it counts as a failure rather than noise.
    const failures: string[] = [];
    tab.listen((event) => {
        if (event.method === "Fetch.requestPaused") {
            tab.page("Fetch.fulfillRequest", {
                body: btoa("null"),
                requestId: event.params.requestId,
                responseCode: 200,
                responseHeaders: [{ name: "content-type", value: "application/json" }],
            }).catch((error: unknown) => failures.push(`could not answer the session lookup: ${String(error)}`));
        }
    });
    await tab.page("Fetch.enable", { patterns: [{ urlPattern: `${origin}/api/auth/*` }] });

    for (const { path, status } of PAGES) {
        const url = origin + path;
        // A page served with an error status logs its own load as a failed resource.
        const ownStatus = (text: string) => status !== 200 && text.endsWith(` ${url}`);
        const watch = watchPage(tab, { expected: (text) => text.includes(convexHost) || ownStatus(text), origin, url });
        await tab.page("Page.navigate", { url });
        const hydrated = (await waitForHydration(tab, watch, TIMEOUT_MS)) !== null;
        // Lazy chunks and effects that run after hydration get a moment to start, then until the network stays
        // quiet for QUIET_MS (at most SETTLE_MS) to finish or fail.
        await sleep(1500);
        const open = await settle(watch, { quietMs: QUIET_MS, settleMs: SETTLE_MS });
        watch.stop();
        const problems = [
            ...watch.problems,
            ...open.map((request) => `still loading after ${SETTLE_MS / 1000}s: ${request}`),
        ];

        const alert = await tab.evaluate(ALERT);
        if (typeof alert === "string") {
            problems.unshift(`shows an alert: ${alert}`);
        }
        if (watch.documentStatus() !== status) {
            problems.unshift(`expected HTTP ${status}, got ${watch.documentStatus()}`);
        }
        if (!hydrated) {
            problems.unshift(`never hydrated within ${TIMEOUT_MS / 1000}s`);
        }
        console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${path}`);
        failures.push(...problems.map((problem) => `${path}: ${problem}`));
    }
    tab.close();
    return failures;
}
