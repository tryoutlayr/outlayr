import { MoneyManagerSnapshotError, readMoneyManagerSnapshot } from "@outlayr/importer/sources/money-manager/snapshot";
import type { SqlAll } from "@outlayr/importer/sources/money-manager/snapshot";
import { describe, expect, it } from "vite-plus/test";

import { openMoneyManagerSnapshot } from "@/lib/test-money-manager";

describe("readMoneyManagerSnapshot", () => {
    it("fails when a required table cannot be read", () => {
        const all: SqlAll = () => {
            throw new Error("no such table: account");
        };
        expect(() => readMoneyManagerSnapshot(all)).toThrow(MoneyManagerSnapshotError);
        try {
            readMoneyManagerSnapshot(all);
        } catch (error) {
            expect(error).toMatchObject({ operation: "read", table: "account" });
        }
    });

    it("resolves entered currency, a null transfer leg, and deleted rows", () => {
        const snapshot = openMoneyManagerSnapshot();
        const cop = snapshot.entries.find((entry) => entry.uid === "e-cop");
        expect(cop).toMatchObject({
            accountAmount: 20.8,
            amount: 76_481,
            currency: "COP",
            defaultAmount: 20.8,
        });

        expect(snapshot.transfers.find((transfer) => transfer.uid === "t-onesided")).toMatchObject({
            fromAmount: 30,
            toAmount: 30,
            toCurrency: "USD",
        });
        expect(snapshot.accounts.find((account) => account.uid === "zinli-hidden")?.hidden).toBe(true);
        expect(snapshot.accounts.find((account) => account.uid === "zinli")?.hidden).toBe(false);
        expect(snapshot.accounts.find((account) => account.uid === "old")).toMatchObject({ removed: true });
        expect(snapshot.removedEntryCount).toBe(1);
        expect(snapshot.entries.some((entry) => entry.uid === "e-removed")).toBe(false);
        expect(snapshot.accounts.find((account) => account.uid === "cash")?.mmColor).toBe("#FF0000");
        expect(snapshot.accounts.find((account) => account.uid === "visa")?.mmColor).toBe("#0000FF");
    });

    it("skips and counts rows whose date cannot be read", () => {
        const snapshot = openMoneyManagerSnapshot({ badDates: true });
        expect(snapshot.entries.some((entry) => entry.uid === "e-bad-date")).toBe(false);
        expect(snapshot.transfers.some((transfer) => transfer.uid === "t-bad-date")).toBe(false);
        expect(snapshot.unreadRowCount).toBe(2);
    });
});
