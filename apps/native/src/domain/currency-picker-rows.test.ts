import { describe, expect, it } from "vite-plus/test";

import type { Language } from "@/i18n/languages";

import { currencyPickerRows } from "./currency-picker-rows";

function codes(query: string, language: Language, favourites: readonly string[] = []): string[] {
    return currencyPickerRows(favourites, query, language).flatMap((row) =>
        row.kind === "currency" ? [row.code] : []
    );
}

describe("currencyPickerRows", () => {
    it("finds a currency by its name on screen, whatever the accents and case", () => {
        for (const query of ["dólar", "DOLAR", " Dólar "]) {
            expect(codes(query, "es")).toContain("USD");
        }
        expect(codes("couronne tcheque", "fr")).toStrictEqual(["CZK"]);
        expect(codes("WEISSRUSSISCHER", "de")).toStrictEqual(["BYN"]);
        expect(codes("pa'anga", "pt")).toStrictEqual(["TOP"]);
    });

    it("still finds it by its English name, code and symbol", () => {
        for (const query of ["mexican", "mxn", "mx$"]) {
            expect(codes(query, "es")).toStrictEqual(["MXN"]);
        }
    });

    it("sorts by the name on screen after the suggested ones, an accented letter beside its plain one", () => {
        const spanish = codes("", "es");
        expect(spanish.slice(0, 2)).toStrictEqual(["USD", "VES"]);
        // Córdoba, Corona, Dólar, Euro: unfolded, both accented names would fall behind every plain one.
        const names = ["NIO", "CZK", "CAD", "EUR"];
        expect(spanish.filter((code) => names.includes(code))).toStrictEqual(names);
    });

    it("keeps favourites on top in their own order, once", () => {
        const listed = codes("", "de", ["EUR", "ARS"]);
        expect(listed.slice(0, 3)).toStrictEqual(["EUR", "ARS", "USD"]);
        expect(listed.filter((code) => code === "EUR")).toHaveLength(1);
    });
});
