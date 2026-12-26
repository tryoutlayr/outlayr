import { describe, expect, it } from "vite-plus/test";

import { editDictated, mergeDictation, rowDraft } from "./dictation";
import type { ResolvedVoiceEntry } from "./voice-entry";

function expense(merchant: string, amount: number, accountId: string | null = null): ResolvedVoiceEntry {
    return {
        accountId,
        accountUnresolved: accountId === null,
        amount,
        categoryId: "food",
        categoryUnresolved: false,
        currency: "USD",
        date: new Date(2026, 11, 26),
        details: null,
        domain: null,
        income: false,
        kind: "entry",
        merchant,
        pendingCategory: null,
        recurrence: null,
        spokenAccount: null,
    };
}

describe("dictation across pauses", () => {
    const coffee = expense("Coffee", 4.5, "cash");
    const market = expense("Market", 32);
    const taxi = expense("Taxi", 12, "zelle");
    it("keeps spoken order through a correction and a reordered final, without duplicating previews", () => {
        const first = mergeDictation([], [coffee, market]);
        const cash = expense("Market", 32, "cash");
        const next = mergeDictation(first, [cash, coffee, taxi]);
        expect(mergeDictation(next, [coffee, cash, taxi]).map(rowDraft)).toStrictEqual([coffee, cash, taxi]);
    });
    it("retains two identical purchases and matches an edited row by its original words", () => {
        const first = mergeDictation([], [coffee, coffee, market]);
        const edit = expense("Groceries", 30, "bank");
        const edited = first.map((row, i) => (i === 2 ? { ...row, edit } : row));
        const next = mergeDictation(edited, [coffee, expense("Market", 31, "cash"), coffee, taxi]);
        expect(next.map(rowDraft)).toStrictEqual([coffee, coffee, edit, taxi]);
    });
    it("keeps earlier entries when Say more returns only new purchases and does not revive a removed row", () => {
        const prior = [{ original: coffee, removed: true }, { original: market }];
        const extra = expense("Lunch", 18);
        const more = mergeDictation(prior, [taxi, extra], { beforeTake: 2 });
        const full = mergeDictation(more, [coffee, market, taxi, extra], { beforeTake: 2 });
        expect(full.filter((row) => !row.removed).map(rowDraft)).toStrictEqual([market, taxi, extra]);
    });
    it("keeps every earlier entry when Say more repeats one of them and adds another", () => {
        const first = mergeDictation([], [coffee, market], { final: true });
        const lunch = expense("Lunch", 18);
        const more = mergeDictation(first, [coffee, lunch], { beforeTake: 2, final: true });
        expect(more.map(rowDraft)).toStrictEqual([coffee, market, coffee, lunch]);
    });
    it("answers the account once for every row that named none, and yields to one said later", () => {
        const water = expense("Water", 2);
        const unknown = { ...expense("Bread", 3), spokenAccount: "Savins" };
        const [selected, ...others] = mergeDictation([], [market, water, unknown]);
        if (!selected) {
            throw new Error("No row to answer");
        }
        const answered = editDictated([selected, ...others], selected, expense("Market", 32, "bank"));
        expect(answered.map((row) => rowDraft(row).accountId)).toStrictEqual(["bank", "bank", null]);
        const later = mergeDictation(answered, [market, expense("Water", 2, "cash"), unknown]);
        expect(later.map((row) => rowDraft(row).accountId)).toStrictEqual(["bank", "cash", null]);
    });
    it("drops a misheard extra item at Finish without dropping a prior take", () => {
        const rows = mergeDictation([], [coffee, market, taxi]);
        expect(mergeDictation(rows, [market], { beforeTake: 1, final: true }).map(rowDraft)).toStrictEqual([
            coffee,
            market,
        ]);
    });
    it("distinguishes another identical purchase in Say more from a correction of the last take", () => {
        const first = mergeDictation([], [coffee]);
        const more = mergeDictation(first, [coffee], { beforeTake: 1 });
        expect(mergeDictation(more, [coffee], { beforeTake: 1 }).map(rowDraft)).toStrictEqual([coffee, coffee]);
        const changed = expense("Coffee", 6, "cash");
        expect(mergeDictation(first, [changed], { beforeTake: 1, correction: true }).map(rowDraft)).toStrictEqual([
            changed,
        ]);
    });
});
