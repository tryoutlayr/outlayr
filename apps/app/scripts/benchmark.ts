// With a production build running locally, run NODE_OPTIONS=--max-http-header-size=131072 vpx scripts/benchmark.ts.
// Use a disposable Convex on 47310 and the web app on 47312. Seed once with vpx scripts/seed-benchmark.ts.
// BENCH_TOKEN is one local JWT for repeats, or comma-separated sessions of that same account, one per request.
import { createHash } from "node:crypto";

import { api } from "@outlayr/backend/convex/_generated/api";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionArgs } from "convex/server";

const sessions = process.env.BENCH_TOKEN?.split(",") ?? [];
let [token] = sessions;
if (!token) {
    throw new Error("Set BENCH_TOKEN to the local test account's JWT.");
}
const client = new ConvexHttpClient("http://127.0.0.1:47310", { auth: token });
const tables: NonNullable<FunctionArgs<typeof api.sync.pullSinceV2>["tables"]> = [
    "accounts",
    "appMeta",
    "budgetPlans",
    "budgets",
    "categories",
    "installmentAllocations",
    "installmentPlans",
    "installments",
    "mainBudget",
    "outsideMoves",
    "outsidePayments",
    "savingsGoals",
    "tags",
    "transactionAttachments",
    "transactionSplits",
    "transactionTags",
    "transactions",
    "transfers",
];
const now = new Date();
const since = (months: number) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1);
const recent = (months: number) =>
    client.query(api.sync.pullRecent, { since: since(months), tables: tables.filter((t) => t !== "transactionTags") });
const queries = {
    "sync.pullSinceV2": () => client.query(api.sync.pullSinceV2, { cursor: 0, limit: 5000, tables }),
    "sync.pullSinceV2/profiles": () =>
        client.query(api.sync.pullSinceV2, { cursor: 0, limit: 5000, tables: ["profiles"] }),
    "sync.pullRecent/home": () => recent(13),
    "sync.pullRecent/accounts": () => recent(12),
    "sync.pullRecent/transactions": () => recent(1),
    "ledger.exchangeRates": () => client.query(api.ledger.exchangeRates, {}),
    "sync.currentSeq": () => client.query(api.sync.currentSeq, {}),
};
const pages = [
    "/",
    "/accounts",
    "/accounts/net-worth",
    "/transactions",
    "/budgets",
    "/budgets/plan",
    "/goals",
    "/debts",
    "/installments",
    "/insights",
    "/insights/breakdown",
    "/insights/cash-flow",
    "/insights/recap",
    "/insights/reports",
    "/insights/year",
    "/recurring",
    "/rules",
];
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
async function page(path: string) {
    const start = performance.now();
    const response = await fetch(`http://127.0.0.1:47312${path}`, {
        headers: { cookie: `better-auth.convex_jwt=${token}` },
        redirect: "manual",
    });
    const html = await response.text();
    const ms = performance.now() - start;
    const timing = response.headers.get("server-timing");
    if (
        response.status !== 200 ||
        !html.includes("Merchant 1") ||
        html.includes("data-route-error") ||
        !timing?.includes("rows")
    ) {
        throw new Error(`${path} ${response.status} ${timing}`);
    }
    const content = html.replaceAll(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "").replaceAll(/<[^>]*>/gu, "");
    return { ms, hash: digest(content), bytes: Buffer.byteLength(html), timing };
}
async function query(read: () => Promise<unknown>) {
    const start = performance.now();
    const result = await read();
    const ms = performance.now() - start;
    if (result === null) {
        throw new Error("Missing query result");
    }
    const json = JSON.stringify(result);
    return { ms, hash: digest(json), bytes: Buffer.byteLength(json) };
}
const selected = process.argv.slice(2);
const cases = [
    ...Object.entries(queries).map(([name, read]) => ({ name, run: () => query(read) })),
    ...pages.map((name) => ({ name, run: () => page(name) })),
].filter((c) => !selected.length || selected.includes(c.name));
const runs = Number(process.env.BENCH_RUNS ?? 7);
if (!Number.isSafeInteger(runs) || runs < 1 || runs % 2 === 0 || !cases.length) {
    throw new Error("Select at least one case and an odd positive BENCH_RUNS.");
}
const results = new Map(cases.map(({ name }) => [name, { failures: 0, samples: new Array<number>() }]));
for (let round = -1; round < runs; round += 1) {
    for (const [index, { name, run }] of cases.entries()) {
        // Sequential requests avoid timing contention with the rest of the sweep.
        const session = sessions.length === 1 ? sessions[0] : sessions[(round + 1) * cases.length + index];
        if (!session) {
            throw new Error("Supply one token or a distinct session per request.");
        }
        token = session;
        client.setAuth(token);
        const stats = results.get(name);
        if (!stats) {
            throw new Error(name);
        }
        const start = performance.now();
        try {
            const result = await run();
            console.log(JSON.stringify({ round, name, ...result }));
            if (round >= 0) {
                stats.samples.push(result.ms);
            }
        } catch (error) {
            const ms = performance.now() - start;
            console.error(JSON.stringify({ round, name, ms, error: String(error) }));
            if (round >= 0) {
                stats.failures += 1;
            }
            process.exitCode = 1;
        }
    }
    cases.reverse();
}
for (const [name, { failures, samples }] of results) {
    samples.sort((a, b) => a - b);
    const median = failures === 0 ? samples[Math.floor(samples.length / 2)] : null;
    console.log(JSON.stringify({ name, failures, median, samples }));
}
