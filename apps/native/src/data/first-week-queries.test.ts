import { describe, expect, it } from "vite-plus/test";

import { transactions } from "@/db/schema";
import { migratedSqlite, testSpendDb } from "@/db/test-database";

import { entryDatesQuery, firstEntryQuery } from "./transactions-core";

const DAY = 86_400_000;
const START = new Date(2026, 11, 1, 12).getTime();

function ledger() {
    const db = testSpendDb(migratedSqlite({ foreignKeys: false }));
    const row = (id: string, at: number, extra: Partial<typeof transactions.$inferInsert> = {}) => ({
        amount: 1,
        date: new Date(at),
        day: new Date(at),
        id,
        income: false,
        month: new Date(at),
        updatedAt: new Date(at),
        ...extra,
    });
    db.insert(transactions)
        .values([
            row("owner-old", START - 30 * DAY, { createdBy: "owner" }),
            row("fee", START - 20 * DAY, { createdBy: "me", feeForId: "x" }),
            row("installment", START - 10 * DAY, { installmentId: "plan" }),
            row("mine", START, { createdBy: "me" }),
            row("unsent", START + DAY),
            row("owner-new", START + 2 * DAY, { createdBy: "owner" }),
        ])
        .run();
    return db;
}

describe("first-week reads", () => {
    it("start at the viewer's own first entry, not a member's, a fee's or an installment's", () => {
        expect(firstEntryQuery(ledger(), "me").all()[0]?.first?.getTime()).toBe(START);
    });

    it("count only rows the viewer logged, including ones not yet stamped by the server", () => {
        const ids = entryDatesQuery(ledger(), "me", START, START + 7 * DAY)
            .all()
            .map((row) => row.id);
        expect(ids.toSorted()).toStrictEqual(["mine", "unsent"]);
    });
});
