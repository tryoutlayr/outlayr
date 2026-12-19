import { setTimeout as sleep } from "node:timers/promises";

// The synthetic ledger the benchmark and the feature driver seed: three USD accounts, twelve categories and
// 3600 transactions over the 1200 days before today, all in UTC days. `features` adds what src/features.ts looks
// for: as many monthly category limits as a free plan holds, and two entries that pin this month and the last.
import type { PushRow } from "@outlayr/backend/confect/sync";
import { api } from "@outlayr/backend/convex/_generated/api";
import { FREE_BUDGETS } from "@outlayr/money/free-limits";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { ConvexHttpClient } from "convex/browser";

import type { ImportRecord } from "../src/components/dashboard/import/store";

const DAY_MS = 86_400_000;
// Pushes of 200 rows hit the 1s mutation limit on a busy machine.
const BATCH = 50;
const TRIES = 5;

export const FIXTURE_IMPORT_ID = "fixture-import";
export const FIXTURE_IMPORT_NAME = "fixture-import.csv";
export const FIXTURE_IMPORT_KEY = "outlayr.imports.v1";

const FIXTURE_IMPORT_ENTRIES = [
    { amount: 40, categoryId: "c1", localId: "import-1", note: "Imported groceries" },
    { amount: 18.5, categoryId: "c2", localId: "import-2", note: "Imported transit" },
    { amount: 12.25, categoryId: "c3", localId: "import-3", note: "Imported pharmacy" },
    { amount: 29.25, categoryId: "c4", localId: "import-4", note: "Imported books" },
] as const;

export function fixtureImportRecord(at = Date.now()): ImportRecord {
    return {
        accountIds: ["a0"],
        at,
        createdAccountIds: [],
        createdCategoryIds: [],
        currency: "USD",
        duplicates: 0,
        entryIds: FIXTURE_IMPORT_ENTRIES.map((entry) => entry.localId),
        id: FIXTURE_IMPORT_ID,
        in: 0,
        inCount: 0,
        name: FIXTURE_IMPORT_NAME,
        out: FIXTURE_IMPORT_ENTRIES.reduce((sum, entry) => sum + entry.amount, 0),
        outCount: FIXTURE_IMPORT_ENTRIES.length,
        repairPending: false,
        source: "csv",
        statement: null,
        transferIds: [],
        undoPending: false,
        undoneAt: null,
    };
}

/** The browser's import history entry for the fixture batch, which `?batch=` resolves against. */
export function fixtureImportStorage(userId: string, at = Date.now()) {
    return {
        key: `${FIXTURE_IMPORT_KEY}:${userId}`,
        value: JSON.stringify([fixtureImportRecord(at)]),
    };
}

/** Browser-side seed for the fixture import, so `?batch=${FIXTURE_IMPORT_ID}` resolves in a fresh profile. */
export function fixtureImportScript(userId: string) {
    const { key, value } = fixtureImportStorage(userId);
    return `try { localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)}); } catch {}`;
}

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
    type TransactionFields = Extract<PushRow, { table: "transactions" }>["fields"];
    const transaction = (
        localId: string,
        i: number,
        date: number,
        note: string,
        changes: Partial<TransactionFields> = {}
    ) => {
        const day = Math.floor(date / DAY_MS) * DAY_MS;
        const d = new Date(day);
        const amount = i % 12 === 0 ? 300 : (100 + ((i * 97) % 5000)) / 100;
        const row = {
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
                ...changes,
            },
        } satisfies PushRow;
        rows.push(row);
        return { ...row.fields, localId };
    };
    for (let i = 0; i < 3600; i += 1) {
        transaction(
            `t${i}`,
            i,
            start + Math.floor(i / 3) * DAY_MS + (9 + (i % 3) * 4) * 3_600_000,
            `Merchant ${i % 97}`
        );
    }
    const todayAt = (hour: number) => Math.min(today + hour * 3_600_000, Date.now());
    for (const [index, localId] of ["review-1", "review-2", "review-3"].entries()) {
        transaction(localId, 30 + index, todayAt(8 + index), ["Bakery", "Corner shop", "Pharmacy"][index] ?? "", {
            unreviewed: true,
        });
    }
    for (const [index, localId] of ["uncategorized-1", "uncategorized-2"].entries()) {
        transaction(localId, 40 + index, todayAt(11 + index), ["Market", "Bookshop"][index] ?? "", {
            categoryId: null,
        });
    }
    for (const [index, entry] of FIXTURE_IMPORT_ENTRIES.entries()) {
        transaction(entry.localId, 60 + index, todayAt(16 + index), entry.note, {
            accountId: "a0",
            amount: entry.amount,
            amountUsd: entry.amount,
            categoryId: entry.categoryId,
            income: false,
            unreviewed: false,
        });
    }
    transaction("ves-1", 50, todayAt(14), "Caracas lunch", {
        amount: 7360,
        amountUsd: 18.4,
        currency: "VES",
        exchangeRate: 400,
        exchangeRateType: "official",
    });
    const moveDate = todayAt(15);
    const thisMonth = new Date(today);
    const startDate = Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth(), 1);
    rows.push({
        deletedAt: null,
        updatedAt: moveDate,
        table: "transfers",
        localId: "transfer-1",
        fields: {
            date: moveDate,
            dateCreated: start,
            day: today,
            exchangeRate: null,
            exchangeRateType: null,
            fromAccountId: "a0",
            fromAmount: 120,
            fromAmountUsd: 120,
            fromCurrency: "USD",
            month: startDate,
            note: "Move to savings",
            toAccountId: "a2",
            toAmount: 120,
            toAmountUsd: 120,
            toCurrency: "USD",
        },
    });
    if (features) {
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
        rows.push({
            ...meta,
            table: "savingsGoals",
            localId: "g0",
            fields: {
                accountId: "a2",
                currency: "USD",
                dateCreated: start,
                exchangeRate: null,
                name: "Emergency fund",
                sortOrder: 0,
                startAmount: 250,
                startAmountUsd: 250,
                targetAmount: 2000,
                targetAmountUsd: 2000,
                targetDate: today + 365 * DAY_MS,
            },
        });
        transaction("recurring-streaming", 80, today - 30 * DAY_MS + 9 * 3_600_000, "Streaming plan", {
            accountId: "a0",
            amount: 12.99,
            amountUsd: 12.99,
            categoryId: "c2",
            income: false,
            recurringCoefficient: 1,
            recurringType: RECURRING_TYPE.monthly,
        });
        transaction("recurring-gym", 81, today - 29 * DAY_MS + 9 * 3_600_000, "Gym membership", {
            accountId: "a0",
            amount: 25,
            amountUsd: 25,
            categoryId: "c3",
            income: false,
            recurringCoefficient: 1,
            recurringType: RECURRING_TYPE.monthly,
        });
        const monthly = { recurringType: RECURRING_TYPE.monthly };
        transaction("recurring-internet", 91, today - 33 * DAY_MS, "Internet", {
            ...monthly,
            amount: 12_000,
            amountUsd: 30,
            currency: "VES",
            exchangeRate: 400,
        });
        transaction("recurring-salary", 96, today - 24 * DAY_MS, "Salary", {
            ...monthly,
            amount: 2800,
            amountUsd: 2800,
        });
        transaction("recurring-domain", 97, today - 356 * DAY_MS, "Domain renewal", {
            amount: 120,
            amountUsd: 120,
            recurringType: RECURRING_TYPE.yearly,
        });
        transaction("recurring-course", 98, today - 42 * DAY_MS, "Course", {
            ...monthly,
            recurringEndDate: today - 42 * DAY_MS,
        });
        const music = transaction("recurring-music", 99, today - 20 * DAY_MS, "Music lessons", {
            onceRecurring: true,
        });
        const pause = {
            fromId: music.localId,
            resumes: null,
            seed: { ...music, ...monthly },
            since: new Date(today - DAY_MS).toISOString().slice(0, 10),
            toId: null,
        };
        rows.push({
            ...meta,
            table: "appMeta",
            localId: "recurring",
            fields: { value: JSON.stringify({ dismissed: [], paused: [pause] }) },
        });
        // Three steady charges nobody marked recurring, so the Detected queue has candidates to review.
        for (const [name, index, amount, accountId, categoryId] of [
            ["Figma", 82, 12, "a0", "c5"],
            ["Dropbox", 85, 10, "a1", "c6"],
        ] as const) {
            for (const [step, offset] of [88, 58, 27].entries()) {
                transaction(
                    `${name.toLowerCase()}-${step}`,
                    index + step,
                    today - offset * DAY_MS + 9 * 3_600_000,
                    name,
                    {
                        accountId,
                        amount,
                        amountUsd: amount,
                        categoryId,
                        income: false,
                    }
                );
            }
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
