import { setTimeout as sleep } from "node:timers/promises";

// The synthetic ledger the benchmark and the feature driver seed: three USD accounts, twelve categories and
// 3600 transactions over the 1200 days before today, all in UTC days. `features` adds what src/features.ts looks
// for: as many monthly category limits as a free plan holds, and two entries that pin this month and the last.
import type { PushRow } from "@outlayr/backend/confect/sync";
import { api } from "@outlayr/backend/convex/_generated/api";
import { FREE_BUDGETS } from "@outlayr/money/free-limits";
import type { ConvexHttpClient } from "convex/browser";

const DAY_MS = 86_400_000;
// Pushes of 200 rows hit the 1s mutation limit on a busy machine.
const BATCH = 50;
const TRIES = 5;

/** Tries `work` again while `retry` says its failure is passing, at most five times in all. */
export async function retrying<Result>(work: () => Promise<Result>, retry: (error: unknown) => boolean) {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await work();
        } catch (error) {
            if (attempt >= TRIES || !retry(error)) {
                throw error;
            }
            console.error(
                `Retrying (${attempt}/${TRIES - 1}): ${error instanceof Error ? error.message : String(error)}`
            );
            await sleep(1000 * attempt);
        }
    }
}

// Convex stops a function at its time limit and rolls its writes back, which a loaded local backend hits now and then.
const timedOut = (error: unknown) => error instanceof Error && error.message.includes("Function execution timed out");

export function fixtureRows({ features = false }: { features?: boolean } = {}) {
    const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
    const start = today - 1200 * DAY_MS;
    const appearance = { customColor: null, emoji: null, icon: null, imageColor: null, imageKey: null };
    const meta = { deletedAt: null, updatedAt: start };
    const rows: PushRow[] = [];
    for (const [i, name] of ["Checking", "Cash", "Savings"].entries()) {
        rows.push({
            ...meta,
            table: "accounts",
            localId: `a${i}`,
            fields: {
                ...appearance,
                currency: "USD",
                dateCreated: start,
                initialBalance: 250,
                initialBalanceDate: start,
                initialBalanceUsd: 250,
                name,
                sortOrder: i,
            },
        });
    }
    for (let i = 0; i < 12; i += 1) {
        rows.push({
            ...meta,
            table: "categories",
            localId: `c${i}`,
            fields: {
                color: "#456789",
                dateCreated: start,
                emoji: null,
                icon: null,
                income: i === 0,
                name: `Category ${i}`,
                parentId: null,
                sortOrder: i,
            },
        });
    }
    const transaction = (localId: string, i: number, date: number, note: string) => {
        const day = Math.floor(date / DAY_MS) * DAY_MS;
        const d = new Date(day);
        const amount = i % 12 === 0 ? 300 : (100 + ((i * 97) % 5000)) / 100;
        rows.push({
            deletedAt: null,
            updatedAt: date,
            table: "transactions",
            localId,
            fields: {
                ...appearance,
                accountId: `a${(i % 7) % 3}`,
                amount,
                amountUsd: amount,
                categoryId: `c${i % 12}`,
                currency: "USD",
                date,
                day,
                details: null,
                exchangeRate: 1,
                exchangeRateType: "official",
                income: i % 12 === 0,
                month: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
                note,
                onceRecurring: false,
                recurringCoefficient: 1,
                recurringEndDate: null,
                recurringType: 0,
            },
        });
    };
    for (let i = 0; i < 3600; i += 1) {
        transaction(
            `t${i}`,
            i,
            start + Math.floor(i / 3) * DAY_MS + (9 + (i % 3) * 4) * 3_600_000,
            `Merchant ${i % 97}`
        );
    }
    if (features) {
        const thisMonth = new Date(today);
        const startDate = Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth(), 1);
        // Never in the future, which the ledger could hold back as scheduled.
        transaction("today", 1, Math.min(today + 9 * 3_600_000, Date.now()), "Corner coffee");
        transaction("month-end", 2, startDate - DAY_MS + 9 * 3_600_000, "Month-end rent");
        for (const [i, amount] of [400, 250, 600, 150].slice(0, FREE_BUDGETS).entries()) {
            rows.push({
                ...meta,
                table: "budgets",
                localId: `b${i}`,
                fields: {
                    amount,
                    amountUsd: amount,
                    categoryId: `c${i + 1}`,
                    currency: "USD",
                    dateCreated: start,
                    green: false,
                    name: null,
                    rollover: false,
                    startDate,
                    type: 3,
                },
            });
        }
    }
    return rows;
}

/** Pushes the rows into the signed-in account's empty ledger. */
export async function seedLedger(client: ConvexHttpClient, rows: readonly PushRow[]) {
    const current = await retrying(() => client.query(api.sync.pullSinceV2, { cursor: 0, limit: 1 }), timedOut);
    if (!current || current.rows.length > 0) {
        throw new Error("Expected a signed-in empty ledger.");
    }
    for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        const result = await retrying(
            () => client.mutation(api.sync.push, { deviceId: "fixture", rows: batch }),
            timedOut
        );
        if (result.accepted !== batch.length) {
            throw new Error(JSON.stringify(result));
        }
    }
    // Without built summaries a light page load falls back to the whole pull (docs/internals/web-rendering.md).
    await retrying(() => client.mutation(api.ledgerCells.build, {}), timedOut);
}
