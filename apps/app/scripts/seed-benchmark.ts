import type { PushRow } from "@outlayr/backend/confect/sync";
// Run once against a disposable local instance with an empty synthetic account.
import { api } from "@outlayr/backend/convex/_generated/api";
import { ConvexHttpClient } from "convex/browser";

const token = process.env.BENCH_TOKEN;
if (!token) {
    throw new Error("Set BENCH_TOKEN to the local test account's JWT.");
}
const client = new ConvexHttpClient("http://127.0.0.1:47310", { auth: token });
const current = await client.query(api.sync.pullSinceV2, { cursor: 0, limit: 1 });
if (!current || current.rows.length) {
    throw new Error("Expected a signed-in empty ledger.");
}

const dayMs = 86_400_000;
const today = Math.floor(Date.now() / dayMs) * dayMs;
const start = today - 1200 * dayMs;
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
for (let i = 0; i < 3600; i += 1) {
    const day = start + Math.floor(i / 3) * dayMs;
    const date = day + (9 + (i % 3) * 4) * 3_600_000;
    const d = new Date(day);
    const amount = i % 12 === 0 ? 300 : (100 + ((i * 97) % 5000)) / 100;
    rows.push({
        deletedAt: null,
        updatedAt: date,
        table: "transactions",
        localId: `t${i}`,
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
            note: `Merchant ${i % 97}`,
            onceRecurring: false,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: 0,
        },
    });
}
for (let i = 0; i < rows.length; i += 200) {
    const batch = rows.slice(i, i + 200);
    const result = await client.mutation(api.sync.push, { deviceId: "benchmark", rows: batch });
    if (result.accepted !== batch.length) {
        throw new Error(JSON.stringify(result));
    }
}
await client.mutation(api.ledgerCells.build, {});
