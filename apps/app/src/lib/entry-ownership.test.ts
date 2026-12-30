import { describe, expect, it } from "vite-plus/test";

import { deletionOf } from "./delete-writes";
import { ownershipIn } from "./entry-ownership";
import { UNSENT_SEQ } from "./profile-authors";
import { installmentPlanRow, installmentRow, ledgerBooks, transactionRow } from "./test-ledger";

const NOW = Date.parse("2026-11-08T15:00:00Z");

const envelope = (localId: string, createdBy: string | null, seq = 7) => ({
    createdBy,
    deletedAt: null,
    deviceId: "phone",
    localId,
    seq,
    updatedAt: 5,
    userId: "owner:family",
});

const entry = (localId: string, createdBy: string | null, extra: Partial<Parameters<typeof transactionRow>[0]> = {}) =>
    transactionRow({
        ...envelope(localId, createdBy),
        accountId: "chase",
        amount: 10,
        amountUsd: 10,
        categoryId: "food",
        date: NOW,
        day: NOW,
        exchangeRate: 1,
        month: NOW,
        note: localId,
        ...extra,
    });

describe("ownershipIn", () => {
    it("offers a member the deletes the server takes, and no others", () => {
        const books = ledgerBooks({
            installmentPlans: [installmentPlanRow({ ...envelope("plan", null), transactionId: "laptop" })],
            installments: [installmentRow({ ...envelope("first", null), planId: "plan" })],
            transactions: [
                entry("mine", "me"),
                entry("theirs", "other"),
                // Before the profile was shared nothing was stamped: those are the owner's.
                entry("before-sharing", null),
                { ...entry("just-added", null), seq: UNSENT_SEQ },
                entry("laptop", "other"),
                entry("my-payment", "me", { installmentId: "first" }),
            ],
        });
        const { deletesOthers, holdsOthers, takesOthers } = ownershipIn(books, "me");
        const offered = books.transactions.map((row) => row.localId).filter((id) => !deletesOthers(id));
        expect(offered).toEqual(["mine", "just-added", "my-payment"]);

        const erased = (id: string) => deletionOf(books, [id], NOW).rows;
        // The payment alone is an edit; with its account goes a part of someone else's purchase.
        expect(takesOthers(erased("mine"))).toBe(false);
        expect(takesOthers(erased("my-payment"))).toBe(true);

        const carrier = books.transactions.find((row) => row.localId === "theirs") ?? null;
        expect(holdsOthers({ carrier }, NOW - 1)).toBe(true);
        // Already charged, so pausing leaves it.
        expect(holdsOthers({ carrier }, NOW + 1)).toBe(false);
    });
});
