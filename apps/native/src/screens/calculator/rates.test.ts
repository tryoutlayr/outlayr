import { buildRateTable } from "@outlayr/money/valuation";
import { expect, test } from "vite-plus/test";

import { referenceRates } from "./rates";

test("EUR to VES uses the published euro quote even if the USD cross-rate differs", () => {
    const date = "2026-12-10";
    const source = () => ({ date, fetchedAt: 0 });
    const official = {
        ...buildRateTable([
            { date, quote: "VES", rate: 900 },
            { date, quote: "EUR", rate: 0.9 },
        ]),
        source,
    };
    const euro = { ...buildRateTable([{ date, quote: "VES", rate: 1100 }]), source };
    const day = new Date(date);
    const quotes = referenceRates("EUR", "VES", day, { official, eur_reference: euro });
    expect(quotes[0]?.value).toBe(1100);
    expect(referenceRates("EUR", "VES", day, { official })[0]?.value).toBeNull();
});
