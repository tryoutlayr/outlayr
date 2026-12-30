import { seededCategoryId } from "@outlayr/money/category-rules";
import { DbClient } from "@tanstack/react-db";
import { expect, it } from "vite-plus/test";

import { ledgerDependencies } from "./db";
import { ledgerBooks, preloadLedger } from "./ledger-db";
import type { PulledRow } from "./ledger-sync";
import { lacksStartingCategories } from "./onboarding";
import { restoreStartingCategories } from "./starting-categories";
import { fakeConvex, pulled } from "./test-convex";

const GROCERIES = seededCategoryId("Groceries", false);
const FUEL = seededCategoryId("Fuel", false);
const RENT = seededCategoryId("Rent", false);
const HOME = seededCategoryId("Home", false);

const category = (localId: string, seq: number, name: string, more: Partial<PulledRow> = {}) =>
    pulled("categories", localId, seq, {
        fields: { color: null, icon: null, income: false, name, parentId: null, preset: null, sortOrder: 0 },
        ...more,
    });

const entry = (categoryId: string, seq: number) => pulled("transactions", `t${seq}`, seq, { fields: { categoryId } });

async function restored(rows: PulledRow[]) {
    const pushes: { localId: string; name: unknown; updatedAt: number }[] = [];
    const db = new DbClient(
        ledgerDependencies(
            fakeConvex({
                push: (_, args) => {
                    for (const { fields, localId, updatedAt } of args.rows) {
                        pushes.push({ localId, name: "name" in fields ? fields.name : null, updatedAt });
                    }
                    return Promise.resolve({ accepted: args.rows.length, nextSeq: 99, skipped: 0, superseded: 0 });
                },
                rows,
            })
        )
    );
    await preloadLedger(db);
    const lacking = lacksStartingCategories(ledgerBooks(db));
    await restoreStartingCategories(db, (preset) => `Mi ${preset}`);
    return { ids: new Set(pushes.map((row) => row.localId)), lacking, pushes };
}

it("puts back the starting categories an account never held, older than any edit", async () => {
    const { ids, lacking, pushes } = await restored([
        entry(GROCERIES, 1),
        category(FUEL, 2, "Gas"),
        category(RENT, 3, "Rent", { deletedAt: 5 }),
    ]);

    expect(lacking).toBe(true);
    expect(ids.size).toBe(12);
    expect(ids).not.toContain(FUEL);
    expect(ids).not.toContain(RENT);
    expect(pushes).toContainEqual({ localId: GROCERIES, name: "Mi Groceries", updatedAt: 0 });
});

it("leaves out one the person made again, unless an entry or a rule still uses the old one", async () => {
    const { ids } = await restored([
        entry(GROCERIES, 1),
        category("a", 2, "groceries"),
        category("b", 3, "Fuel"),
        category("c", 4, "Rent"),
        category("d", 5, "Mi Home"),
        pulled("appMeta", "rules", 6, { fields: { value: JSON.stringify([{ categoryId: RENT }]) } }),
    ]);

    expect([GROCERIES, RENT, FUEL, HOME].map((id) => ids.has(id))).toStrictEqual([true, true, false, false]);
});

it("adds nothing to a ledger set up from another app's export", async () => {
    const { pushes } = await restored([entry("pets", 1), category("pets", 2, "Pets")]);

    expect(pushes).toStrictEqual([]);
});

it("leaves an unused ledger to the web setup, which adds its own", async () => {
    const { lacking } = await restored([pulled("appMeta", "homeTimeZone", 1, { fields: { value: "Asia/Tokyo" } })]);

    expect(lacking).toBe(false);
});
