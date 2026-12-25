import { decimalsFor } from "@outlayr/money/currency";
import { describe, expect, it } from "vite-plus/test";

import { parseAmount } from "@/lib/account-writes";
import { numberLocale } from "@/lib/exchange-locale";
import { money } from "@/lib/ledger";

describe("editable amount text", () => {
    it.each(["XCG", "USD"])("round-trips a %s figure for an es-ES reader", (currency) => {
        const readerLocale = numberLocale("es-ES", { country: null, languages: [] });
        expect(readerLocale).toBe("es-ES");
        for (const amount of [12_345.67, 1000, 250_000]) {
            expect(parseAmount(money(amount, currency, "auto", true, readerLocale), decimalsFor(currency))).toBe(
                amount
            );
        }
    });
});
