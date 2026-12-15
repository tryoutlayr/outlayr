// Replays a feature from src/features.ts in headless Chrome as a new account with a seeded ledger, against the
// local Convex in packages/backend/.env.local, and saves a screenshot. Refuses any deployment that is not local.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve as resolvePath } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";

import { ConvexHttpClient } from "convex/browser";

import { features } from "../src/features";
import type { Step } from "../src/features";
import { ALERT, freePort, launchChrome, openTab, settle, waitForHydration, waitForLine, watchPage } from "./chrome";
import type { Tab } from "./chrome";
import { fixtureRows, retrying, seedLedger } from "./fixture-ledger";

const APP_DIR = resolvePath(import.meta.dirname, "..");
const BACKEND_DIR = resolvePath(APP_DIR, "../../packages/backend");
const ENV_FILE = join(BACKEND_DIR, ".env.local");
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const SESSION_COOKIE = "better-auth.session_token";
const CONVEX_START_MS = 300_000;
const HYDRATE_MS = 60_000;
const SEE_MS = 15_000;
// The log stream lags behind the request that wrote the email when the machine is busy.
const CODE_MS = 45_000;
const SETTLE = { quietMs: 300, settleMs: 5000 };
// Every step after the page has settled; a click's requests are the ones it fires before the page is quiet again.
const AFTER_CLICK_MS = 500;
// "A click never waits on the network" (AGENTS.md) is about data; a lazy chunk or an icon is not.
const CODE_REQUESTS = new Set(["Font", "Image", "Media", "Script", "Stylesheet"]);
// Covers a cold Convex start and a first Vite compile; past it something hung.
const WATCHDOG_MS = 600_000;

const isFeatureId = (id: string): id is keyof typeof features => Object.hasOwn(features, id);
const [id = ""] = process.argv.slice(2);
if (!isFeatureId(id)) {
    console.error(`Usage: vpx scripts/drive.ts <feature>\nFeatures: ${Object.keys(features).join(", ")}`);
    process.exit(1);
}
const feature = features[id];

const readEnv = () =>
    existsSync(ENV_FILE)
        ? new Map(
              readFileSync(ENV_FILE, "utf-8")
                  .split("\n")
                  .map((line) =>
                      line
                          .replace(/#.*$/u, "")
                          .trim()
                          .match(/^([A-Z_]+)=["']?(.*?)["']?$/u)
                  )
                  .filter((match) => match !== null)
                  .map(([, key = "", value = ""]) => [key, value])
          )
        : new Map<string, string>();

// `convex dev` names a local deployment `local:…` or `anonymous:…`; anything else is a cloud one.
const localDeployment = () => {
    const env = readEnv();
    const deployment = env.get("CONVEX_DEPLOYMENT");
    if (deployment === undefined) {
        return null;
    }
    // The CLI writes the URLs under the name the project's framework reads, which here is Vite's.
    const convexUrl = env.get("CONVEX_URL") ?? env.get("VITE_CONVEX_URL") ?? "";
    const siteUrl = env.get("CONVEX_SITE_URL") ?? env.get("VITE_CONVEX_SITE_URL") ?? "";
    const local = (url: string) => URL.canParse(url) && LOCAL_HOSTS.has(new URL(url).hostname);
    if (!/^(?:local|anonymous):/u.test(deployment) || !local(convexUrl) || !local(siteUrl)) {
        throw new Error(`${ENV_FILE} names ${deployment} at ${convexUrl}; drive only runs against a local deployment.`);
    }
    return { convexUrl, deployment, siteUrl };
};

const answers = (url: string) =>
    fetch(`${url}/version`, { signal: AbortSignal.timeout(2000) })
        .then((response) => response.ok)
        .catch(() => false);

const children: ChildProcess[] = [];
// `vp` runs the real command as its own child, so each child leads a process group and stops with all of it.
const spawnChild = (command: string, args: string[], cwd: string, env: Record<string, string> = {}) => {
    const child = spawn(command, args, {
        cwd,
        detached: true,
        env: { ...process.env, ...env },
        stdio: ["ignore", "pipe", "pipe"],
    });
    child.on("error", (error) => console.error(error.message));
    children.push(child);
    return child;
};
const stopChild = (child: ChildProcess) => {
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
        try {
            process.kill(-child.pid, "SIGTERM");
        } catch {
            // The group already exited.
        }
    }
};

const run = (args: string[]) =>
    new Promise<boolean>((resolve, reject) => {
        spawnChild("vp", ["exec", "convex", ...args], BACKEND_DIR).on("exit", (code) =>
            code === 0 ? resolve(true) : reject(new Error(`convex ${args.join(" ")} exited with ${code}`))
        );
    });

// A fresh local deployment refuses its first push until JWKS is set, then `convex dev` retries on its own.
async function startConvex() {
    const fresh = localDeployment() === null;
    const log = join(out, "convex.log");
    writeFileSync(log, "");
    console.log(
        `Starting a local Convex, logging to ${log} (keep \`convex dev\` running in packages/backend to skip this)...`
    );
    const convex = spawnChild(
        "vp",
        ["exec", "convex", "dev", "--typecheck", "disable"],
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
            run(["env", "set", "JWKS", ""]).catch(ready.reject);
        }
    };
    convex.stdout?.on("data", onData);
    convex.stderr?.on("data", onData);
    convex.on("exit", (code) => ready.reject(new Error(`convex dev exited with ${code}:\n${output}`)));
    const timer = setTimeout(
        () => ready.reject(new Error(`convex dev was not ready after 5 minutes:\n${output}`)),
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
const authPost = (siteUrl: string, path: string, body: Record<string, string>) =>
    new Promise<{ body: string; cookies: string[]; status: number }>((resolve, reject) => {
        const payload = JSON.stringify(body);
        const request = httpRequest(
            `${siteUrl}/api/auth/${path}`,
            {
                headers: { "content-length": Buffer.byteLength(payload), "content-type": "application/json" },
                method: "POST",
            },
            (response) => {
                let text = "";
                response.on("data", (chunk: Buffer) => {
                    text += String(chunk);
                });
                response.on("end", () =>
                    resolve({
                        body: text,
                        cookies: response.headers["set-cookie"] ?? [],
                        status: response.statusCode ?? 0,
                    })
                );
            }
        );
        request.on("error", reject);
        request.end(payload);
    });

// With no email provider set, the backend logs every email instead of sending it (`sendEmail.ts`).
async function emailedCode(email: string) {
    const logs = spawnChild("vp", ["exec", "convex", "logs", "--history", "200", "--jsonl"], BACKEND_DIR);
    const escaped = email.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
    const pattern = new RegExp(String.raw`\[mail\] to ${escaped}:.*?\b(\d{6})\b`, "u");
    const timer = setTimeout(() => stopChild(logs), CODE_MS);
    try {
        const [, code = ""] = await waitForLine(logs.stdout ?? process.stdin, pattern, "convex logs");
        return code;
    } catch {
        throw new Error(`No code for ${email} in the Convex logs. Leave EMAIL_PROVIDER unset on the local deployment.`);
    } finally {
        clearTimeout(timer);
        stopChild(logs);
    }
}

// A new account per run, signed up the way a person does: email, password, then the emailed code. A retry takes a
// new address, since a sign-up that failed partway can leave its user behind.
async function signUp(siteUrl: string) {
    const email = `drive-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
    const signUpResponse = await authPost(siteUrl, "sign-up/email", {
        email,
        name: "Drive",
        password: crypto.randomUUID(),
    });
    if (signUpResponse.status !== 200) {
        throw new Error(`Sign-up failed with HTTP ${signUpResponse.status}: ${signUpResponse.body}`);
    }
    const verified = await authPost(siteUrl, "email-otp/verify-email", { email, otp: await emailedCode(email) });
    const session = verified.cookies
        .map((cookie) => cookie.split(";")[0] ?? "")
        .find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
        ?.slice(SESSION_COOKIE.length + 1);
    if (verified.status !== 200 || !session) {
        throw new Error(`Verifying ${email} failed with HTTP ${verified.status}: ${verified.body}`);
    }
    const tokenResponse = await fetch(`${siteUrl}/api/auth/convex/token`, {
        headers: { cookie: `${SESSION_COOKIE}=${session}` },
    });
    const { token } = (await tokenResponse.json()) as { token?: string };
    if (!token) {
        throw new Error(`No Convex token for ${email} (HTTP ${tokenResponse.status}).`);
    }
    return { email, session, token };
}

async function startWeb(convexUrl: string, siteUrl: string) {
    const port = await freePort();
    const web = spawnChild("vp", ["dev", "--port", String(port), "--strictPort"], APP_DIR, {
        VITE_CONVEX_SITE_URL: siteUrl,
        VITE_CONVEX_URL: convexUrl,
    });
    web.stderr?.on("data", (data: Buffer) => process.stderr.write(data));
    await waitForLine(web.stdout ?? process.stdin, /Local:.*localhost:\d+/u, "The web dev server");
    return `http://localhost:${port}`;
}

const SELECTOR = /^(label|text)="(.*)"$/su;
// Finds the first visible element a person would call by that name and answers the middle of it on screen.
const locate = (selector: string) => {
    const [, kind = "", value = ""] = selector.match(SELECTOR) ?? [];
    return `(() => {
        const kind = ${JSON.stringify(kind)}, value = ${JSON.stringify(value)};
        const clickable = "a,button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=checkbox],[role=radio],[role=switch]";
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
        const text = (el) => (el.innerText ?? "").trim().replace(/\\s+/g, " ");
        const named = kind === "label"
            ? [...document.querySelectorAll(clickable)].filter((el) => (el.getAttribute("aria-label") ?? text(el)) === value)
            : [...document.querySelectorAll("body *")].filter((el) => text(el) === value && ![...el.children].some((child) => text(child) === value));
        const el = named.find(visible);
        if (!el) return null;
        el.scrollIntoView({ block: "center", inline: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`;
};

async function press(tab: Tab, selector: string) {
    const deadline = Date.now() + SEE_MS;
    for (;;) {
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
        await sleep(100);
    }
}

async function see(tab: Tab, text: string) {
    for (const deadline = Date.now() + SEE_MS; Date.now() < deadline;) {
        if ((await tab.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`)) === true) {
            return;
        }
        await sleep(100);
    }
    throw new Error(`"${text}" never appeared within ${SEE_MS / 1000}s`);
}

const describe = (step: Step) => ("press" in step ? `press ${step.press}` : `see "${step.see}"`);

const out = join(tmpdir(), "outlayr-verify", `web-${id}`);
mkdirSync(out, { recursive: true });
const proof = join(out, `${id}.png`);
let chrome: Awaited<ReturnType<typeof launchChrome>> | undefined;
const failures: string[] = [];
const stopAll = async () => {
    await chrome?.stop();
    for (const child of children) {
        stopChild(child);
    }
};
const watchdog = setTimeout(() => {
    console.error(`drive took longer than ${WATCHDOG_MS / 60_000} minutes.`);
    void stopAll().finally(() => process.exit(1));
}, WATCHDOG_MS);

try {
    const { convexUrl, siteUrl } = await backend();
    const account = await retrying(() => signUp(siteUrl));
    console.log(`Signed up ${account.email}; seeding its ledger...`);
    await seedLedger(new ConvexHttpClient(convexUrl, { auth: account.token }), fixtureRows({ budgets: true }));
    const origin = await startWeb(convexUrl, siteUrl);
    chrome = await launchChrome(["--lang=en-US", "--accept-lang=en-US"]);
    const tab = await openTab(chrome.browserUrl);
    await tab.page("Emulation.setDeviceMetricsOverride", {
        deviceScaleFactor: 1,
        height: 900,
        mobile: false,
        width: 1440,
    });
    await tab.page("Network.setCookie", { httpOnly: true, name: SESSION_COOKIE, url: origin, value: account.session });

    const url = origin + feature.link;
    // The dev server compiles a route on its first request, so the first load warms it and the second is timed.
    const load = async () => {
        const watch = watchPage(tab, { origin, url });
        await tab.page("Page.navigate", { url });
        const hydratedAt = await waitForHydration(tab, watch, HYDRATE_MS, 50);
        await settle(watch, SETTLE);
        return { hydratedAt, watch };
    };
    (await load()).watch.stop();
    const { hydratedAt, watch } = await load();
    if (hydratedAt === null) {
        failures.push(`never hydrated within ${HYDRATE_MS / 1000}s`);
    }

    const clicks: string[] = [];
    for (const step of feature.steps) {
        try {
            if ("see" in step) {
                await see(tab, step.see);
                continue;
            }
            const data: string[] = [];
            let code = 0;
            const stopCounting = tab.listen((event) => {
                if (event.method !== "Network.requestWillBeSent") {
                    return;
                }
                if (CODE_REQUESTS.has(event.params.type ?? "")) {
                    code += 1;
                } else {
                    data.push(`${event.params.request.method} ${event.params.request.url}`);
                }
            });
            await press(tab, step.press);
            await sleep(AFTER_CLICK_MS);
            await settle(watch, SETTLE);
            stopCounting();
            clicks.push(
                `${describe(step)}: ${data.length} data requests, ${code} code or asset loads${data.map((line) => `\n    ${line}`).join("")}`
            );
        } catch (error) {
            failures.push(`${describe(step)}: ${error instanceof Error ? error.message : String(error)}`);
            break;
        }
    }
    await settle(watch, SETTLE);
    watch.stop();
    const alert = await tab.evaluate(ALERT);
    if (typeof alert === "string") {
        failures.push(`shows an alert: ${alert}`);
    }
    const screenshot = await tab.page<{ data: string }>("Page.captureScreenshot", { format: "png" });
    writeFileSync(proof, Buffer.from(screenshot.data, "base64"));

    console.log(`\n${feature.proves}`);
    const served = await tab.evaluate(`Math.round(performance.getEntriesByType("navigation")[0]?.responseEnd ?? 0)`);
    console.log(
        `hydrated: ${hydratedAt === null ? "never" : `${hydratedAt} ms`} after navigation, page served in ${String(served)} ms (vp dev, warm)`
    );
    console.log(`page errors: ${watch.problems.length}${watch.problems.map((line) => `\n    ${line}`).join("")}`);
    console.log(`clicks:${clicks.length === 0 ? " none" : clicks.map((line) => `\n  ${line}`).join("")}`);
    console.log(`proof: ${proof}`);
    tab.close();
    failures.push(...watch.problems);
} catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
} finally {
    clearTimeout(watchdog);
    await stopAll();
}
if (failures.length > 0) {
    console.error(`\nFAIL\n${failures.join("\n")}`);
    process.exitCode = 1;
}
