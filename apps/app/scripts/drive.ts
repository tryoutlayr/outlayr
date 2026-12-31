// Replays a feature from src/features.ts in headless Chrome as a new account with a seeded ledger, against the
// local Convex in packages/backend/.env.local, and saves a screenshot. Refuses any deployment that is not local.
// `--phone` replays at phone size with touch. `--hold` then keeps the signed-in browser up for agent-browser.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve as resolvePath } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv, stripVTControlCharacters } from "node:util";

import { ConvexHttpClient } from "convex/browser";

import { features } from "../src/features";
import type { Feature, Step } from "../src/features";
import {
    freePort,
    launchChrome,
    openTab,
    ROUTE_ERROR,
    settle,
    stopChrome,
    waitForHydration,
    waitForLine,
    watchPage,
} from "./chrome";
import type { PageWatch, Tab } from "./chrome";
import { fixtureImportScript, fixtureRows, retrying, seedLedger, seedVesRate } from "./fixture-ledger";

const APP_DIR = resolvePath(import.meta.dirname, "..");
const BACKEND_DIR = resolvePath(APP_DIR, "../../packages/backend");
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
// The Convex CLI prefers any of these over `.env.local`, so one of them could point it at a cloud deployment.
const CLOUD_KEYS = [
    "CONVEX_DEPLOY_KEY",
    "CONVEX_DEPLOYMENT_TOKEN",
    "CONVEX_SELF_HOSTED_URL",
    "CONVEX_SELF_HOSTED_ADMIN_KEY",
];
// Every worktree's deployment is created on port 3210, where one run would take another's backend for its own.
// A pair of ports named by the worktree's path, below the range the system hands out, lets two run at once.
const CONVEX_PORT = 20_000 + (createHash("sha1").update(BACKEND_DIR).digest().readUInt16BE(0) % 5000) * 2;
const SESSION_COOKIE = "better-auth.session_token";
const userIdOf = (token: string) => {
    const payload = token.split(".")[1] ?? "";
    return String((JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as { sub?: unknown }).sub ?? "");
};
const CONVEX_START_MS = 300_000;
const HTTP_MS = 30_000;
const HYDRATE_MS = 60_000;
const SEE_MS = 15_000;
// The log stream lags behind the request that wrote the email when the machine is busy.
const CODE_MS = 45_000;
const SETTLE = { quietMs: 300, settleMs: 5000 };
const AFTER_CLICK_MS = 500;
// "A click never waits on the network" (AGENTS.md) is about data; a lazy chunk or an icon is not.
const CODE_REQUESTS = new Set(["Font", "Image", "Media", "Script", "Stylesheet"]);
// Convex reads and writes ride the client's socket; pings and auth on it are housekeeping.
const CONVEX_DATA = new Set(["Action", "ModifyQuerySet", "Mutation"]);
// Covers a cold Convex start and a first Vite compile; past it something hung.
const WATCHDOG_MS = 600_000;
const STOP_MS = 3000;
// A held run keeps its local Convex on the port every other worktree takes for its own, so it ends by itself.
const HOLD_MS = 900_000;
const FLAGS = new Set(["--hold", "--phone"]);

const isFeatureId = (id: string): id is keyof typeof features => Object.hasOwn(features, id);
const argv = process.argv.slice(2);
const [id = "", ...rest] = argv.filter((arg) => !FLAGS.has(arg));
if (!isFeatureId(id) || rest.length > 0) {
    console.error(
        `Usage: vpx scripts/drive.ts <feature> [--phone] [--hold]\nFeatures: ${Object.keys(features).join(", ")}`
    );
    process.exit(1);
}
const hold = argv.includes("--hold");
const phone = argv.includes("--phone");
const feature: Feature = features[id];
const out = join(tmpdir(), "outlayr-verify", `web-${id}${phone ? "-phone" : ""}`);
mkdirSync(out, { recursive: true });
const proof = join(out, `${id}.png`);
const release = join(out, "release");

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

class TransientError extends Error {
    override name = "TransientError";
}
const transient = (error: unknown) => error instanceof TransientError;

const readEnv = (file: string) => (existsSync(file) ? parseEnv(readFileSync(file, "utf-8")) : {});

// The CLI only treats `local:local-…` and `anonymous:anonymous-…` as local;
// `anonymous:<name>` is cloud deployment `<name>`.
function localDeployment() {
    const fallback = readEnv(join(BACKEND_DIR, ".env"));
    const env = readEnv(join(BACKEND_DIR, ".env.local"));
    const stray = new Set([
        ...CLOUD_KEYS.filter((key) => key in env),
        ...[...CLOUD_KEYS, "CONVEX_DEPLOYMENT"].filter((key) => key in fallback),
    ]);
    if (stray.size > 0) {
        throw new Error(`packages/backend sets ${[...stray].join(", ")}; drive only runs against a local deployment.`);
    }
    const deployment = env.CONVEX_DEPLOYMENT;
    if (deployment === undefined) {
        return null;
    }
    // The CLI writes the URLs under the name the project's framework reads, which here is Vite's.
    const convexUrl = env.CONVEX_URL ?? env.VITE_CONVEX_URL ?? "";
    const siteUrl = env.CONVEX_SITE_URL ?? env.VITE_CONVEX_SITE_URL ?? "";
    const local = (url: string) => URL.canParse(url) && LOCAL_HOSTS.has(new URL(url).hostname);
    if (!/^(?:local:local-|anonymous:anonymous-)\S+$/u.test(deployment) || !local(convexUrl) || !local(siteUrl)) {
        throw new Error(`.env.local names ${deployment} at ${convexUrl}; drive only runs against a local deployment.`);
    }
    return { convexUrl, deployment, siteUrl };
}

const answers = (url: string) =>
    fetch(`${url}/version`, { signal: AbortSignal.timeout(2000) })
        .then((response) => response.ok)
        .catch(() => false);

// A shell's CONVEX_* variables outrank `.env.local` for the CLI and the web server alike, so no child inherits them.
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("CONVEX_")));
const groups = new Set<number>();
// `vp` runs the real command as its own child, so each child leads a process group and stops with all of it.
const spawnChild = (command: string, args: string[], cwd: string, env: Record<string, string> = {}) => {
    const child = spawn(command, args, {
        cwd,
        detached: true,
        env: { ...childEnv, ...env },
        stdio: ["ignore", "pipe", "pipe"],
    });
    child.on("error", (error) => console.error(error.message));
    if (child.pid !== undefined) {
        groups.add(child.pid);
    }
    return child;
};
const signalGroup = (pid: number, signal: NodeJS.Signals | 0) => {
    try {
        process.kill(-pid, signal);
        return true;
    } catch {
        groups.delete(pid);
        return false;
    }
};
async function stopGroups() {
    for (const pid of groups) {
        signalGroup(pid, "SIGTERM");
    }
    for (const deadline = Date.now() + STOP_MS; groups.size > 0 && Date.now() < deadline;) {
        await sleep(100);
        for (const pid of groups) {
            signalGroup(pid, 0);
        }
    }
    for (const pid of groups) {
        signalGroup(pid, "SIGKILL");
    }
}

const exited = (child: ReturnType<typeof spawnChild>, what: string) =>
    new Promise<boolean>((resolve, reject) => {
        child.on("error", reject);
        child.on("exit", (code) => (code === 0 ? resolve(true) : reject(new Error(`${what} exited with ${code}`))));
    });

// A fresh local deployment refuses its first push until JWKS is set, then `convex dev` retries on its own.
async function startConvex() {
    const fresh = localDeployment() === null;
    const log = join(out, "convex.log");
    writeFileSync(log, "");
    console.log(`Starting a local Convex, logging to ${log} (keep \`convex dev\` running to skip this)...`);
    const convex = spawnChild(
        "vp",
        // Tailed function logs would copy the sign-in code into convex.log.
        [
            "exec",
            "convex",
            "dev",
            "--typecheck",
            "disable",
            "--tail-logs",
            "disable",
            "--local-cloud-port",
            String(CONVEX_PORT),
            "--local-site-port",
            String(CONVEX_PORT + 1),
        ],
        BACKEND_DIR,
        fresh ? { CONVEX_AGENT_MODE: "anonymous" } : {}
    );
    let output = "";
    let settingJwks = false;
    const ready = Promise.withResolvers<boolean>();
    const onData = (data: Buffer) => {
        output += stripVTControlCharacters(String(data));
        appendFileSync(log, data);
        if (output.includes("Convex functions ready")) {
            ready.resolve(true);
        } else if (!settingJwks && output.includes("Environment variable JWKS")) {
            settingJwks = true;
            exited(spawnChild("vp", ["exec", "convex", "env", "set", "JWKS", ""], BACKEND_DIR), "convex env set").catch(
                ready.reject
            );
        }
    };
    convex.stdout.on("data", onData);
    convex.stderr.on("data", onData);
    convex.on("error", ready.reject);
    convex.on("exit", (code) => ready.reject(new Error(`convex dev exited with ${code}; see ${log}`)));
    const timer = setTimeout(
        () => ready.reject(new Error(`convex dev was not ready after ${CONVEX_START_MS / 60_000} minutes; see ${log}`)),
        CONVEX_START_MS
    );
    await ready.promise.finally(() => clearTimeout(timer));
}

async function backend() {
    const known = localDeployment();
    if (known === null || !(await answers(known.convexUrl))) {
        await startConvex();
    }
    const deployment = localDeployment();
    if (deployment === null || !(await answers(deployment.convexUrl))) {
        throw new Error("The local Convex did not come up.");
    }
    return deployment;
}

// Node's fetch adds fetch metadata, which makes better-auth demand a browser Origin; a plain request is a server's.
const authRequest = (url: string, { body, cookie }: { body?: Record<string, string>; cookie?: string }) =>
    new Promise<{ body: string; cookies: string[]; status: number }>((resolve, reject) => {
        const payload = body === undefined ? undefined : JSON.stringify(body);
        const headers: Record<string, string | number> = cookie === undefined ? {} : { cookie };
        if (payload !== undefined) {
            headers["content-length"] = Buffer.byteLength(payload);
            headers["content-type"] = "application/json";
        }
        const request = httpRequest(url, { headers, method: payload === undefined ? "GET" : "POST" }, (response) => {
            let text = "";
            response.on("data", (chunk: Buffer) => {
                text += String(chunk);
            });
            response.on("error", reject);
            response.on("close", () =>
                response.complete
                    ? resolve({
                          body: text,
                          cookies: response.headers["set-cookie"] ?? [],
                          status: response.statusCode ?? 0,
                      })
                    : reject(new TransientError(`${url} closed before it answered`))
            );
        });
        request.setTimeout(HTTP_MS, () => request.destroy(new TransientError(`${url} took over ${HTTP_MS / 1000}s`)));
        request.on("error", reject);
        request.end(payload);
    });

// A busy local backend times out better-auth's own queries now and then; those answer 5xx.
const checked = <Answer extends { body: string; status: number }>(
    what: string,
    response: Answer,
    retryOn = (status: number) => status >= 500
) => {
    if (response.status !== 200) {
        const error = `${what} failed with HTTP ${response.status}: ${response.body.slice(0, 300)}`;
        throw retryOn(response.status) ? new TransientError(error) : new Error(error);
    }
    return response;
};

// With no email provider set, the backend logs every email instead of sending it (`sendEmail.ts`).
async function emailedCode(email: string) {
    const logs = spawnChild("vp", ["exec", "convex", "logs", "--history", "200", "--jsonl"], BACKEND_DIR);
    const escaped = email.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
    const pattern = new RegExp(String.raw`\[mail\] to ${escaped}:.*?\b(\d{6})\b`, "u");
    const timer = setTimeout(() => signalGroup(logs.pid ?? 0, "SIGTERM"), CODE_MS);
    try {
        const [, code = ""] = await waitForLine(logs.stdout, pattern, "convex logs");
        return code;
    } catch {
        throw new Error(`No code for ${email} in the Convex logs. Leave EMAIL_PROVIDER unset on the local deployment.`);
    } finally {
        clearTimeout(timer);
        signalGroup(logs.pid ?? 0, "SIGTERM");
    }
}

// A new account per run, signed up the way a person does: email, password, then the emailed code.
async function signUp(siteUrl: string) {
    const auth = `${siteUrl}/api/auth`;
    // A step that failed partway can leave a user behind or spend its code, so a retry starts over on a new address.
    const { email, session } = await retrying(async () => {
        const address = `drive-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
        const body = { email: address, name: "Drive", password: crypto.randomUUID() };
        checked("Sign-up", await authRequest(`${auth}/sign-up/email`, { body }));
        const otp = await emailedCode(address);
        const verified = checked(
            `Verifying ${address}`,
            await authRequest(`${auth}/email-otp/verify-email`, { body: { email: address, otp } })
        );
        const cookie = verified.cookies
            .map((line) => line.split(";")[0] ?? "")
            .find((line) => line.startsWith(`${SESSION_COOKIE}=`));
        if (cookie === undefined) {
            throw new Error(`Verifying ${address} set no session cookie.`);
        }
        return { email: address, session: cookie };
    }, transient);
    // The session was just created, so a 401 here is a session lookup that timed out.
    const token = await retrying(async () => {
        const response = checked(
            `The Convex token for ${email}`,
            await authRequest(`${auth}/convex/token`, { cookie: session }),
            (status) => status === 401 || status >= 500
        );
        const { token: jwt } = JSON.parse(response.body) as { token?: string };
        if (!jwt) {
            throw new Error(`No Convex token for ${email}.`);
        }
        return jwt;
    }, transient);
    return { email, session: session.slice(SESSION_COOKIE.length + 1), token };
}

async function startWeb(convexUrl: string, siteUrl: string) {
    const port = await freePort();
    // Process variables outrank apps/app/.env.local under varlock, so the page and its server render read this Convex.
    // Vite refuses a second dev server per project, and a developer often has one open already.
    const web = spawnChild("vp", ["dev", "--port", String(port), "--strictPort", "--bypass-lock"], APP_DIR, {
        CONVEX_INTERNAL_URL: convexUrl,
        TZ: "UTC",
        VITE_CONVEX_SITE_URL: siteUrl,
        VITE_CONVEX_URL: convexUrl,
    });
    web.stderr.on("data", (data: Buffer) => process.stderr.write(data));
    await waitForLine(web.stdout, /Local:.*localhost:\d+/u, "The web dev server");
    return `http://localhost:${port}`;
}

const SELECTOR = /^(label|text)="(.*)"$/su;
// Finds the first visible element a person would call by that name and answers the middle of it on screen.
const locate = (selector: string) => {
    const [, kind = "", value = ""] = selector.match(SELECTOR) ?? [];
    return `(() => {
        // A view transition's pseudo layer takes pointer events, so a press during one never reaches the page.
        if (document.getAnimations().some((a) => a.effect?.pseudoElement?.startsWith("::view-transition"))) return null;
        const kind = ${JSON.stringify(kind)}, value = ${JSON.stringify(value)};
        const clickable = "a,button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=checkbox],[role=radio],[role=switch]";
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
        const text = (el) => (el.innerText ?? "").trim().replace(/\\s+/g, " ");
        const named = kind === "label"
            ? [...document.querySelectorAll(clickable)].filter((el) => (el.getAttribute("aria-label") ?? text(el)) === value)
            : [...document.querySelectorAll("body *")].filter((el) => text(el) === value && ![...el.children].some((child) => text(child) === value));
        // The middle of the words, not of the block that holds them: another control can sit over its empty half.
        // Held to the block's own box, since a label for screen readers clips its words to a pixel.
        const middle = (el) => {
            const box = el.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(el);
            const words = range.getBoundingClientRect();
            const r = kind === "text" && words.width > 0 ? words : box;
            const mid = (from, to, start, end) => (Math.max(from, start) + Math.min(to, end)) / 2;
            return { x: mid(r.left, r.right, box.left, box.right), y: mid(r.top, r.bottom, box.top, box.bottom) };
        };
        const shown = named.filter(visible);
        // What lies in front can share its name with what is behind: a row of an open list with the button that opened
        // it, a control in a dialog with one on the page.
        const listed = shown.find((each) => each.closest("[role=listbox],[role=menu]"));
        const dialog = [...document.querySelectorAll("[role=dialog],[role=alertdialog]")].filter(visible).at(-1);
        const el = listed ?? shown.find((each) => dialog?.contains(each)) ?? shown[0];
        if (!el) return null;
        el.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
        return middle(el);
    })()`;
};

async function press(tab: Tab, selector: string) {
    for (const deadline = Date.now() + SEE_MS; ; await sleep(100)) {
        const point = await tab.evaluate(locate(selector));
        if (point !== null && typeof point === "object" && "x" in point && "y" in point) {
            const { x, y } = point as { x: number; y: number };
            for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
                await tab.page("Input.dispatchMouseEvent", { button: "left", clickCount: 1, type, x, y });
            }
            return;
        }
        if (Date.now() > deadline) {
            throw new Error(`nothing on screen matches ${selector}`);
        }
    }
}

async function see(tab: Tab, text: string) {
    for (const deadline = Date.now() + SEE_MS; Date.now() < deadline; await sleep(100)) {
        if ((await tab.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`)) === true) {
            return;
        }
    }
    throw new Error(`"${text}" never appeared within ${SEE_MS / 1000}s`);
}

const record = (value: unknown) => (typeof value === "object" && value !== null ? value : {});
// Names the functions a Convex socket frame subscribes to or calls; an unsubscribe or a ping fetches nothing.
const convexData = (payload: string) => {
    const frame = record(JSON.parse(payload));
    const type = "type" in frame ? String(frame.type) : "";
    if (!CONVEX_DATA.has(type)) {
        return null;
    }
    const parts = "modifications" in frame && Array.isArray(frame.modifications) ? frame.modifications : [frame];
    const paths = parts
        .map(record)
        .flatMap((part) =>
            "udfPath" in part && !("type" in part && part.type === "Remove") ? [String(part.udfPath)] : []
        );
    return paths.length > 0 ? `Convex ${type} ${paths.join(", ")}` : null;
};

const describe = (step: Step) => {
    if ("press" in step) {
        return `press ${step.press}`;
    }
    return "type" in step ? `type "${step.type}"` : `see "${step.see}"`;
};
const listed = (lines: readonly string[]) => lines.map((line) => `\n    ${line}`).join("");

// Under `vp dev` a lazy module can take longer than the settle window to compile; only open data counts.
async function settled(watch: PageWatch, problems: string[]) {
    for (const { type, url } of await settle(watch, SETTLE)) {
        if (!CODE_REQUESTS.has(type)) {
            problems.push(`still loading after ${SETTLE.settleMs / 1000}s: ${url}`);
        }
    }
}

// The second load can leave while a write is in flight. Convex then asks to confirm leaving, and Chrome logs
// that it blocked the question, which says nothing about the page.
const asksToLeave = (text: string) => text.includes("'beforeunload' confirmation panel");

const failures: string[] = [];
const stopAll = async () => {
    await Promise.all([stopChrome(), stopGroups()]);
};
const watchdog = setTimeout(() => {
    console.error(`drive took longer than ${WATCHDOG_MS / 60_000} minutes.`);
    void stopAll().finally(() => process.exit(1));
}, WATCHDOG_MS);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
        void stopAll().finally(() => process.exit(130));
    });
}

try {
    const { convexUrl, siteUrl } = await backend();
    const account = await signUp(siteUrl);
    console.log(`Signed up ${account.email}; seeding its ledger...`);
    const seeded = new ConvexHttpClient(convexUrl, { auth: account.token });
    await seedLedger(seeded, fixtureRows({ features: true }));
    // Only drive runs against the local deployment whose admin key the rate seed reads.
    await seedVesRate(seeded);
    const origin = await startWeb(convexUrl, siteUrl);
    const { browserUrl } = await launchChrome(["--lang=en-US", "--accept-lang=en-US"]);
    const tab = await openTab(browserUrl);
    await tab.page(
        "Emulation.setDeviceMetricsOverride",
        phone
            ? { deviceScaleFactor: 2, height: 844, mobile: true, width: 390 }
            : { deviceScaleFactor: 1, height: 900, mobile: false, width: 1440 }
    );
    if (phone) {
        await tab.page("Emulation.setTouchEmulationEnabled", { enabled: true });
    }
    // The fixture's days are UTC days; the page and its server render must agree on which one is today.
    await tab.page("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    await tab.page("Network.setCookie", { httpOnly: true, name: SESSION_COOKIE, url: origin, value: account.session });
    await tab.page("Page.addScriptToEvaluateOnNewDocument", { source: fixtureImportScript(userIdOf(account.token)) });
    const convexSockets = new Set<string>();
    tab.listen((event) => {
        if (event.method === "Network.webSocketCreated" && new URL(event.params.url).host === new URL(convexUrl).host) {
            convexSockets.add(event.params.requestId);
        }
    });

    const url = origin + feature.link;
    // The dev server compiles a route on its first request, so the first load warms it and the second is timed.
    const load = async (problems: string[]) => {
        const watch = watchPage(tab, { expected: asksToLeave, origin, url });
        await tab.page("Page.navigate", { url });
        const hydratedAt = await waitForHydration(tab, watch, HYDRATE_MS, 50);
        if (hydratedAt === null) {
            problems.push(`never hydrated within ${HYDRATE_MS / 1000}s`);
        }
        await settle(watch, SETTLE);
        return { hydratedAt, watch };
    };
    const warmProblems: string[] = [];
    const warm = await load(warmProblems);
    await settled(warm.watch, warmProblems);
    warm.watch.stop();
    warmProblems.push(...warm.watch.problems);
    const problems: string[] = [];
    const { hydratedAt, watch } = await load(problems);

    // A click owns every request until the next click, so a query its result fires late still counts against it.
    const clicks: string[] = [];
    let click: { code: number; data: string[]; step: Step } | undefined;
    const closeClick = () => {
        if (click) {
            const { code, data, step } = click;
            clicks.push(`${describe(step)}: ${data.length} data requests, ${code} code or asset loads${listed(data)}`);
        }
    };
    const stopCounting = tab.listen((event) => {
        if (!click) {
            return;
        }
        if (event.method === "Network.requestWillBeSent") {
            if (CODE_REQUESTS.has(event.params.type ?? "")) {
                click.code += 1;
            } else {
                click.data.push(`${event.params.request.method} ${event.params.request.url}`);
            }
        } else if (event.method === "Network.webSocketFrameSent" && convexSockets.has(event.params.requestId)) {
            const fetched = convexData(event.params.response.payloadData);
            if (fetched) {
                click.data.push(fetched);
            }
        }
    });
    for (const step of feature.steps) {
        if (step.on !== undefined && step.on !== (phone ? "phone" : "desktop")) {
            continue;
        }
        try {
            if ("see" in step) {
                await see(tab, step.see);
                continue;
            }
            if ("type" in step) {
                await tab.page("Input.insertText", { text: step.type });
                await sleep(AFTER_CLICK_MS);
                continue;
            }
            closeClick();
            click = { code: 0, data: [], step };
            await press(tab, step.press);
            await sleep(AFTER_CLICK_MS);
            await settle(watch, SETTLE);
        } catch (error) {
            failures.push(`${describe(step)}: ${message(error)}`);
            break;
        }
    }
    await settled(watch, problems);
    stopCounting();
    closeClick();
    watch.stop();
    problems.unshift(...watch.problems);
    const crash = await tab.evaluate(ROUTE_ERROR);
    if (typeof crash === "string") {
        problems.unshift(`shows the error screen: ${crash}`);
    }
    const screenshot = await tab.page<{ data: string }>("Page.captureScreenshot", { format: "png" });
    writeFileSync(proof, Buffer.from(screenshot.data, "base64"));
    const served = await tab.evaluate(`Math.round(performance.getEntriesByType("navigation")[0]?.responseEnd ?? 0)`);

    console.log(`\n${feature.proves}`);
    console.log(
        `hydrated: ${hydratedAt === null ? "never" : `${hydratedAt} ms`} after navigation, page served in ${String(served)} ms (vp dev, warm)`
    );
    console.log(`page errors: ${problems.length}${listed(problems)}`);
    console.log(`first load errors: ${warmProblems.length}${listed(warmProblems)}`);
    console.log(`clicks:${clicks.length === 0 ? " none" : clicks.map((line) => `\n  ${line}`).join("")}`);
    console.log(`proof: ${proof}`);
    failures.push(...problems, ...warmProblems.map((problem) => `first load: ${problem}`));
    if (hold) {
        clearTimeout(watchdog);
        rmSync(release, { force: true });
        console.log(`failed so far: ${failures.length}${listed(failures)}`);
        console.log(`held for ${HOLD_MS / 60_000} minutes on the tab at ${url}`);
        console.log(`  drive it: agent-browser --cdp ${browserUrl} snapshot`);
        console.log(`  end it:   touch ${release}`);
        for (const deadline = Date.now() + HOLD_MS; Date.now() < deadline && !existsSync(release);) {
            await sleep(500);
        }
    }
    tab.close();
} catch (error) {
    failures.push(message(error));
} finally {
    clearTimeout(watchdog);
    await stopAll();
}
if (failures.length > 0) {
    const needs = feature.needs === undefined ? "" : `\nThis feature needs on the local Convex: ${feature.needs}`;
    console.error(`\nFAIL\n${failures.join("\n")}${needs}`);
    process.exitCode = 1;
}
