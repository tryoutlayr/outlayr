import { describe, expect, it } from "vite-plus/test";

import { transactions } from "@/db/schema";
import { migratedSqlite, testSpendDb } from "@/db/test-database";

import { entryDatesQuery, firstEntryQuery, initialExpensesQuery, regularEntriesQuery } from "./transactions-core";

const DAY = 86_400_000;
const START = new Date(2026, 11, 1, 12).getTime();

function entryRow(id: string, at: number, extra: Partial<typeof transactions.$inferInsert> = {}) {
    return {
        amount: 1,
        date: new Date(at),
        day: new Date(at),
        id,
        income: false,
        month: new Date(at),
        updatedAt: new Date(at),
        ...extra,
    };
}

function ledger() {
    const db = testSpendDb(migratedSqlite({ foreignKeys: false }));
    db.insert(transactions)
        .values([
            entryRow("owner-old", START - 30 * DAY, { createdBy: "owner" }),
            entryRow("fee", START - 20 * DAY, { createdBy: "me", feeForId: "x" }),
            entryRow("installment", START - 10 * DAY, { installmentId: "plan" }),
            entryRow("mine", START, { createdBy: "me" }),
            entryRow("unsent", START + DAY),
            entryRow("owner-new", START + 2 * DAY, { createdBy: "owner" }),
        ])
        .run();
    return db;
}

describe("first-week reads", () => {
    it("does not retire the first expense shortcuts for a transfer, fee, deposit or future or deleted charge", () => {
        const db = testSpendDb(migratedSqlite({ foreignKeys: false }));
        db.insert(transactions)
            .values([
                entryRow("deposit", START, { income: true }),
                entryRow("transfer", START, { transferId: "move" }),
                entryRow("fee", START, { feeForId: "purchase" }),
                entryRow("deleted", START, { deletedAt: new Date(START) }),
                entryRow("future", START + DAY),
                entryRow("purchase", START),
            ])
            .run();
        expect(initialExpensesQuery(db, START).all()).toStrictEqual([{ id: "purchase" }]);
    });

    it("start at the viewer's own first entry, not a member's, a fee's or an installment's", () => {
        expect(firstEntryQuery(ledger(), "me").all()[0]?.first?.getTime()).toBe(START);
    });

    it("count only rows the viewer logged, including ones not yet stamped by the server", () => {
        const ids = entryDatesQuery(ledger(), "me", START, START + 7 * DAY)
            .all()
            .map((row) => row.id);
        expect(ids.toSorted()).toStrictEqual(["mine", "unsent"]);
    });

    it("leave imported, scheduled and other people's entries out of a regular's count", () => {
        const db = ledger();
        db.insert(transactions)
            .values([
                // Written three weeks after its date, like a row of a bank file, on this phone or synced from another.
                entryRow("imported", START - 21 * DAY, { createdBy: "me", updatedAt: new Date(START) }),
                entryRow("imported-ahead", START + DAY, { updatedAt: new Date(START - 21 * DAY) }),
                entryRow("scheduled", START + 9 * DAY),
                entryRow("logged-the-day-after", START, { updatedAt: new Date(START + DAY / 2) }),
            ])
            .run();
        const ids = regularEntriesQuery(db, "me", START + 3 * DAY, 15)
            .all()
            .map((row) => row.id);
        expect(ids.toSorted()).toStrictEqual(["logged-the-day-after", "mine", "unsent"]);
    });
});
