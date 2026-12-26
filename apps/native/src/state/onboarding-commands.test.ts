import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it, vi } from "vite-plus/test";

import { transactions } from "@/db/schema";
import { migratedSqlite, testDatabase, withAsyncTransactions } from "@/db/test-database";
import { appRuntime } from "@/lib/runtime";

import { saveFirstEntryCommand } from "./onboarding-commands";

vi.mock("expo-notifications", () => ({}));

function ledger() {
    const sqlite = migratedSqlite({ foreignKeys: false });
    withAsyncTransactions(sqlite);
    return testDatabase(sqlite);
}

const DRAFT = {
    accountId: null,
    amount: 450,
    categoryId: null,
    currency: null,
    details: null,
    income: false,
    merchant: "",
    schedule: null,
};

async function save(date: Date | undefined) {
    const db = ledger();
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    const result = await saveFirstEntryCommand.run(registry, { date, db, draft: DRAFT, source: "form" });
    registry.dispose();
    expect(AsyncResult.isSuccess(result) && result.value).toBe(true);
    const [row] = await db.select().from(transactions);
    return row;
}

describe("saveFirstEntryCommand", () => {
    it("saves the picked past day with its time of day instead of today", async () => {
        const past = new Date(2026, 10, 3, 21, 45, 30, 250);

        const row = await save(past);

        expect(row?.date.getTime()).toBe(past.getTime());
    });

    it("does not save a future date", async () => {
        const before = Date.now();
        const future = new Date(before + 24 * 60 * 60 * 1000);

        const row = await save(future);

        expect(row?.date.getTime()).toBeGreaterThanOrEqual(before);
        expect(row?.date.getTime()).toBeLessThanOrEqual(Date.now());
    });
});
