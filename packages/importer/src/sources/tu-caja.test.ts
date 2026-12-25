import { describe, expect, it } from "vite-plus/test";

import { analyzeSnapshot } from "../analysis";
import { EMPTY_LEDGER } from "./ledger-fixture";
import { readTuCajaExport, withAccountCurrency, withAccountTarget } from "./tu-caja";
import { HEADER, xlsx } from "./tu-caja-workbook";
import type { Cell } from "./tu-caja-workbook";

const SAMPLE: readonly (readonly Cell[])[] = [
    HEADER,
    ["Comisión", 10, "2026-12-03", "Comisión", "Gasto", "Banesco", "completed"],
    ["Alimentación", 300, "2026-12-03", "Alimentación", "Gasto", "Banesco", "completed"],
    ["Transferencia", 300, "2026-12-03", "Transferencia", "Gasto", "Payoneer", "completed"],
    ["Salario", 300, "2026-12-03", "Salario", "Ingreso", "Payoneer", "completed"],
    ["Otros Gastos", 50, "2026-12-03", "Otros Gastos", "Gasto", "Payoneer", "completed"],
    ["Café", 20, "2026-12-03", "Alimentación", "Gasto", "Banesco", "completed"],
];

function readSample() {
    const result = readTuCajaExport(xlsx(SAMPLE), "USD");
    expect(result.ok).toBeTruthy();
    if (!result.ok) {
        throw new Error("sample did not read");
    }
    return result.reading;
}

describe("readTuCajaExport", () => {
    it("reads the sample into accounts, categories and entries", () => {
        const { snapshot, currencyGuesses } = readSample();

        expect(
            snapshot.accounts.map(({ title, currency, position, uid }) => ({ currency, position, title, uid }))
        ).toStrictEqual([
            { currency: "VES", position: 0, title: "Banesco", uid: "tucaja:account:0" },
            { currency: "USD", position: 1, title: "Payoneer", uid: "tucaja:account:1" },
        ]);
        expect(currencyGuesses).toStrictEqual({ "tucaja:account:0": "VES", "tucaja:account:1": "USD" });

        expect(snapshot.entries).toHaveLength(6);
        for (const entry of snapshot.entries) {
            const account = snapshot.accounts.find((candidate) => candidate.uid === entry.accountUid);
            expect(entry.currency).toBe(account?.currency);
        }

        const salario = snapshot.categories.find((category) => category.title === "Salario");
        const alimentacion = snapshot.categories.find((category) => category.title === "Alimentación");
        expect(salario?.income).toBeTruthy();
        expect(alimentacion?.income).toBeFalsy();
        expect(salario?.uid).not.toBe(alimentacion?.uid);

        const cafe = snapshot.entries.find((entry) => entry.note === "Café");
        const comida = snapshot.entries.find((entry) => entry.amount === 300 && entry.note === "");
        expect(cafe?.categoryUid).toBe(alimentacion?.uid);
        expect(comida).toBeDefined();
        expect(snapshot.unreadRowCount).toBe(0);
    });
});

describe("withAccountCurrency", () => {
    it("rewrites one account and its entries", () => {
        const { snapshot } = readSample();
        const updated = withAccountCurrency(snapshot, "tucaja:account:1", "EUR");

        expect(updated.accounts.find((account) => account.uid === "tucaja:account:1")?.currency).toBe("EUR");
        expect(updated.accounts.find((account) => account.uid === "tucaja:account:0")?.currency).toBe("VES");
        for (const entry of updated.entries) {
            if (entry.accountUid === "tucaja:account:1") {
                expect(entry.currency).toBe("EUR");
            } else {
                expect(entry.currency).toBe("VES");
            }
        }
        expect(snapshot.accounts.find((account) => account.uid === "tucaja:account:1")?.currency).toBe("USD");
    });
});

describe("withAccountTarget", () => {
    it("gives accounts merged into a changed destination their own account back", () => {
        const { snapshot } = readSample();
        const analysis = analyzeSnapshot(snapshot, EMPTY_LEDGER);
        const merged = {
            "tucaja:account:0": { accountKind: "asset", kind: "new" },
            "tucaja:account:1": { intoUid: "tucaja:account:0", kind: "merge" },
        } as const;

        const left = withAccountTarget(merged, "tucaja:account:0", { kind: "skip" }, null, analysis);
        const moved = withAccountTarget(merged, "tucaja:account:0", merged["tucaja:account:0"], "EUR", analysis);
        const same = withAccountTarget(merged, "tucaja:account:0", merged["tucaja:account:0"], "VES", analysis);

        expect(left["tucaja:account:1"]?.kind).toBe("new");
        expect(moved["tucaja:account:1"]?.kind).toBe("new");
        expect(same["tucaja:account:1"]?.kind).toBe("merge");
    });
});
