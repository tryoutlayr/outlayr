import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

// The synthetic ledger the benchmark and the feature driver seed: three USD accounts, twelve categories and
// 3600 transactions over the 1200 days before today, all in UTC days. `features` adds what src/features.ts looks
// for: as many monthly category limits as a free plan holds, and two entries that pin this month and the last.
import type { PushRow } from "@outlayr/backend/confect/sync";
import { api } from "@outlayr/backend/convex/_generated/api";
import { utcDateString } from "@outlayr/money/dates";
import { FREE_BUDGETS } from "@outlayr/money/free-limits";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

import type { ImportRecord } from "../src/components/dashboard/import/store";

declare module "convex/browser" {
    interface ConvexHttpClient {
        setAdminAuth: (token: string) => void;
    }
}

const DAY_MS = 86_400_000;
const LOCAL_CONVEX_CONFIG = resolve(import.meta.dirname, "../../../packages/backend/.convex/local/default/config.json");
const VES_PER_USD = 400;
const upsertRates = makeFunctionReference<
    "mutation",
    {
        date: string;
        fetchedAt: number;
        rates: { quote: string; rate: number; rateType: "official" }[];
        source: "cotizave";
    },
    null
>("exchangeRates:upsertRates");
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

const fixtureToday = () => Math.floor(Date.now() / DAY_MS) * DAY_MS;

function localAdminKey() {
    const config: { adminKey?: unknown } = JSON.parse(readFileSync(LOCAL_CONVEX_CONFIG, "utf-8"));
    if (typeof config.adminKey !== "string") {
        throw new TypeError(`No adminKey in ${LOCAL_CONVEX_CONFIG}`);
    }
    return config.adminKey;
}

export function fixtureRows({ features = false }: { features?: boolean } = {}) {
    const today = fixtureToday();
    const start = today - 1200 * DAY_MS;
    const appearance = { customColor: null, emoji: null, icon: null, imageColor: null, imageKey: null };
    const meta = { deletedAt: null, updatedAt: start };
    const rows: PushRow[] = [];
    for (const [i, name] of ["Checking", "Visa Platinum", "Amex Gold"].entries()) {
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
                kind: i === 0 ? "asset" : "liability",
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
        // The Debts fixture: one card, six open people and one settled person, all dated relative to today.
        type TransferFields = Extract<PushRow, { table: "transfers" }>["fields"];
        const debtDay = (offset: number) => today + offset * DAY_MS;
        const debtDate = (offset: number) => debtDay(offset) + 12 * 3_600_000;
        const debtMonth = (at: number) => {
            const d = new Date(at);
            return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
        };
        let debtSort = 3;
        const addAccount = (localId: string, name: string, currency: string) => {
            rows.push({
                ...meta,
                table: "accounts",
                localId,
                fields: {
                    ...appearance,
                    currency,
                    dateCreated: start,
                    initialBalance: 0,
                    initialBalanceDate: today - 1200 * DAY_MS,
                    initialBalanceUsd: 0,
                    kind: "person",
                    name,
                    sortOrder: debtSort,
                } as Extract<PushRow, { table: "accounts" }>["fields"],
            });
            debtSort += 1;
        };
        const addTransfer = (
            localId: string,
            fromAccountId: string,
            toAccountId: string,
            amount: number,
            offset: number,
            note: string
        ) => {
            const date = debtDate(offset);
            const fields: TransferFields = {
                date,
                dateCreated: start,
                day: debtDay(offset),
                exchangeRate: null,
                exchangeRateType: null,
                fromAccountId,
                fromAmount: amount,
                fromAmountUsd: amount,
                fromCurrency: "USD",
                month: debtMonth(date),
                note,
                toAccountId,
                toAmount: amount,
                toAmountUsd: amount,
                toCurrency: "USD",
            };
            rows.push({ ...meta, table: "transfers", localId, fields });
        };
        const addPlan = (
            localId: string,
            accountId: string,
            startAmount: number,
            createdOffset: number,
            targetOffset: number
        ) => {
            const created = debtDate(createdOffset);
            rows.push({
                ...meta,
                table: "savingsGoals",
                localId,
                fields: {
                    accountId,
                    currency: "USD",
                    dateCreated: created,
                    exchangeRate: null,
                    name: "Payoff plan",
                    sortOrder: 0,
                    startAmount,
                    startAmountUsd: startAmount,
                    targetAmount: 0,
                    targetAmountUsd: 0,
                    targetDate: debtDate(targetOffset),
                },
            });
        };

        addAccount("person-camila", "Camila Pérez", "USD");
        addAccount("person-tomas", "Tomás Gil", "USD");
        addAccount("person-casa", "Casa Norte", "USD");
        addAccount("person-sofia", "Sofía Rojas", "USD");
        addAccount("person-diego", "Diego León", "USD");
        addAccount("person-luis", "Luis Vera", "VES");
        addAccount("person-valeria", "Valeria Díaz", "USD");
        rows.push({
            ...meta,
            table: "accounts",
            localId: "card-visa",
            fields: {
                ...appearance,
                creditLimit: 3000,
                currency: "USD",
                dateCreated: start,
                initialBalance: -310,
                initialBalanceDate: today - 1200 * DAY_MS,
                initialBalanceUsd: -310,
                kind: "liability",
                name: "Visa Platinum",
                sortOrder: debtSort,
                statementDay: 15,
            },
        });

        // Camila: lent $86 on Dec 10, payoff plan missed Dec 16.
        addTransfer("debt-camila-lent", "a0", "person-camila", 86, -9, "Dinner");
        addPlan("plan-camila", "person-camila", 86, -9, -3);
        // Tomás: sold on credit $140, due Dec 23.
        transaction("debt-tomas-sold", 140, debtDate(-11), "Camera lens", {
            accountId: "person-tomas",
            amount: 140,
            amountUsd: 140,
            categoryId: "c0",
            income: true,
        });
        addPlan("plan-tomas", "person-tomas", 140, -11, 4);
        // Casa Norte: bought on credit $180, due Dec 29.
        transaction("debt-casa-bought", 141, debtDate(-9), "Repair", {
            accountId: "person-casa",
            amount: 180,
            amountUsd: 180,
            categoryId: "c1",
            income: false,
        });
        addPlan("plan-casa", "person-casa", -180, -9, 10);
        // Sofía: borrowed $800 Oct 24, paid back $160 Oct 30 and Nov 24, $160 a month by Mar 24.
        addTransfer("debt-sofia-borrowed", "person-sofia", "a0", 800, -56, "Moving costs");
        addTransfer("debt-sofia-paid-1", "a0", "person-sofia", 160, -50, "");
        addTransfer("debt-sofia-paid-2", "a0", "person-sofia", 160, -25, "");
        addPlan("plan-sofia", "person-sofia", -800, -56, 95);
        // Diego: borrowed $65, no plan.
        addTransfer("debt-diego-borrowed", "person-diego", "a0", 65, -8, "Taxi");
        // Luis: lent Bs 9,600 outside Outlayr, no plan.
        rows.push({
            deletedAt: null,
            updatedAt: debtDate(-4),
            table: "outsideMoves",
            localId: "debt-luis-lent",
            fields: {
                accountId: "person-luis",
                adjustment: false,
                amount: 9600,
                amountUsd: 24,
                date: debtDate(-4),
                note: "Groceries",
            },
        });
        // Valeria: lent $50, paid back outside Outlayr, settled.
        addTransfer("debt-valeria-lent", "a0", "person-valeria", 50, -17, "Tickets");
        rows.push({
            deletedAt: null,
            updatedAt: debtDate(-7),
            table: "outsideMoves",
            localId: "debt-valeria-paid",
            fields: {
                accountId: "person-valeria",
                adjustment: false,
                amount: -50,
                amountUsd: -50,
                date: debtDate(-7),
                note: "",
            },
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
        // Installment sample ledger: six active plans, one paid off, and a VES account at 400 per dollar.
        for (const [localId, name, currency] of [
            ["a5", "Cashea", "USD"],
            ["a6", "Mercantil", "VES"],
        ] as const) {
            rows.push({
                ...meta,
                table: "accounts",
                localId,
                fields: {
                    ...appearance,
                    currency,
                    dateCreated: start,
                    initialBalance: 0,
                    initialBalanceDate: start,
                    initialBalanceUsd: 0,
                    kind: currency === "USD" ? "liability" : "asset",
                    name,
                    sortOrder: Number(localId.slice(1)),
                },
            });
        }
        for (const [localId, name, sortOrder] of [
            ["c12", "Electronics", 12],
            ["c13", "Books", 13],
        ] as const) {
            rows.push({
                ...meta,
                table: "categories",
                localId,
                fields: {
                    color: "#456789",
                    dateCreated: start,
                    emoji: null,
                    icon: null,
                    income: false,
                    name,
                    parentId: null,
                    sortOrder,
                },
            });
        }
        const todayDate = new Date(today);
        const dayOfOffset = (offset: number) => {
            const d = new Date(today + offset * DAY_MS);
            return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
        };
        const monthDay = (offset: number, day: number) =>
            Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth() + offset, day, 12);
        const plan = (localId: string, accountId: string, transactionId: string, dateCreated: number) =>
            rows.push({
                ...meta,
                table: "installmentPlans",
                localId,
                fields: { accountId, dateCreated, transactionId },
            });
        const installment = (localId: string, planId: string, sequence: number, amount: number, dueDate: number) =>
            rows.push({
                ...meta,
                table: "installments",
                localId,
                fields: { amount, dueDate, planId, sequence },
            });
        const purchase = (
            localId: string,
            accountId: string,
            categoryId: string,
            date: number,
            note: string,
            amount: number,
            currency: "USD" | "VES" = "USD"
        ) =>
            transaction(localId, 130, date, note, {
                accountId,
                amount,
                amountUsd: currency === "VES" ? amount / 400 : amount,
                categoryId,
                currency,
                exchangeRate: currency === "VES" ? 400 : null,
                exchangeRateType: currency === "VES" ? "official" : null,
                income: false,
            });
        const payment = (
            localId: string,
            planId: string | undefined,
            toAccountId: string,
            day: number,
            usd: number,
            original = usd,
            currency: "USD" | "VES" = "USD"
        ) => {
            const d = new Date(day);
            rows.push({
                ...meta,
                updatedAt: day,
                table: "transfers",
                localId,
                fields: {
                    date: day,
                    dateCreated: day,
                    day: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
                    exchangeRate: currency === "VES" ? 400 : null,
                    exchangeRateType: currency === "VES" ? "official" : null,
                    fromAccountId: "a0",
                    fromAmount: usd,
                    fromAmountUsd: usd,
                    fromCurrency: "USD",
                    installmentPlanId: planId,
                    month: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
                    note: "",
                    toAccountId,
                    toAmount: original,
                    toAmountUsd: usd,
                    toCurrency: currency,
                },
            });
        };
        const schedule = (
            planId: string,
            accountId: string,
            purchaseId: string,
            name: string,
            categoryId: string,
            purchaseAt: number,
            currency: "USD" | "VES",
            rowsIn: readonly { amount: number; day: number; sequence: number }[]
        ) => {
            purchase(
                purchaseId,
                accountId,
                categoryId,
                purchaseAt,
                name,
                rowsIn.reduce((sum, r) => sum + r.amount, 0),
                currency
            );
            plan(planId, accountId, purchaseId, purchaseAt);
            for (const row of rowsIn) {
                installment(`${planId}-${row.sequence}`, planId, row.sequence, row.amount, row.day);
            }
        };

        schedule(
            "macbook",
            "a1",
            "buy-macbook",
            "MacBook Air",
            "c12",
            dayOfOffset(-113),
            "USD",
            [-3, -2, -1, 0, 1, 2].map((month, index) => ({
                amount: 200,
                day: monthDay(month, 15),
                sequence: index + 1,
            }))
        );
        for (const [index, month] of [-3, -2, -1].entries()) {
            payment(`pay-macbook-${index + 1}`, "macbook", "a1", monthDay(month, 15), 200);
        }
        payment("pay-macbook-4", "macbook", "a1", dayOfOffset(-7), 80);

        schedule(
            "iphone",
            "a2",
            "buy-iphone",
            "iPhone 16",
            "c12",
            dayOfOffset(-188),
            "USD",
            [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((month, index) => ({
                amount: 75,
                day: monthDay(month, 20),
                sequence: index + 1,
            }))
        );
        for (const [index, month] of [-6, -5, -4, -3, -2, -1].entries()) {
            payment(`pay-iphone-${index + 1}`, "iphone", "a2", monthDay(month, 20), 75);
        }

        schedule(
            "design-books",
            "a1",
            "buy-books",
            "Design books",
            "c13",
            dayOfOffset(-12),
            "USD",
            [-5, 2, 9, 16].map((offset, index) => ({
                amount: 15,
                day: dayOfOffset(offset),
                sequence: index + 1,
            }))
        );
        payment("pay-books-1", "design-books", "a1", dayOfOffset(-5), 15);

        schedule(
            "dining-table",
            "a6",
            "buy-table",
            "Dining table",
            "c12",
            dayOfOffset(-102),
            "VES",
            [-3, -2, -1, 0, 1, 2].map((month, index) => ({
                amount: 16_000,
                day: monthDay(month, 22),
                sequence: index + 1,
            }))
        );
        for (const [index, month] of [-3, -2, -1].entries()) {
            payment(`pay-table-${index + 1}`, "dining-table", "a6", monthDay(month, 22), 40, 16_000, "VES");
        }

        schedule("headphones", "a5", "buy-headphones", "Headphones", "c12", dayOfOffset(-24), "USD", [
            { amount: 60, day: dayOfOffset(-24), sequence: 0 },
            { amount: 30, day: dayOfOffset(-10), sequence: 1 },
            { amount: 30, day: dayOfOffset(4), sequence: 2 },
            { amount: 30, day: dayOfOffset(18), sequence: 3 },
        ]);
        payment("pay-headphones-0", "headphones", "a5", dayOfOffset(-24), 60);
        payment("pay-headphones-1", "headphones", "a5", dayOfOffset(-10), 30);
        // No plan claims this one, so a backdated purchase on the card can take it as its payment.
        payment("pay-cashea-loose", undefined, "a5", dayOfOffset(-20), 100);

        schedule(
            "flights",
            "a2",
            "buy-flights",
            "Flights to Bogotá",
            "c12",
            dayOfOffset(-99),
            "USD",
            [-3, -2, -1, 0].map((month, index) => ({
                amount: 65,
                day: monthDay(month, 27),
                sequence: index + 1,
            }))
        );
        for (const [index, month] of [-3, -2, -1].entries()) {
            payment(`pay-flights-${index + 1}`, "flights", "a2", monthDay(month, 27), 65);
        }

        schedule(
            "studio-monitor",
            "a1",
            "buy-monitor",
            "Studio monitor",
            "c12",
            dayOfOffset(-84),
            "USD",
            [-2, -1, 0].map((month, index) => ({
                amount: 100,
                day: monthDay(month, 8),
                sequence: index + 1,
            }))
        );
        for (const [index, month] of [-2, -1, 0].entries()) {
            payment(`pay-monitor-${index + 1}`, "studio-monitor", "a1", monthDay(month, 8), 100);
        }
    }
    return rows;
}

// The rate table is global and only writable through the internal upsert, so the local fixture uses the
// local deployment's admin key.
export async function seedVesRate(client: ConvexHttpClient) {
    const admin = new ConvexHttpClient(client.url);
    admin.setAdminAuth(localAdminKey());
    const today = fixtureToday();
    await retrying(
        () =>
            admin.mutation(upsertRates, {
                date: utcDateString(today),
                fetchedAt: Date.now(),
                rates: [{ quote: "VES", rate: VES_PER_USD, rateType: "official" }],
                source: "cotizave",
            }),
        timedOut
    );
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
