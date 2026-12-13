import { pairRateSource } from "@/data/transfer-rates";
import type { TransferRateTable } from "@/data/transfer-rates";
import { marketRateFor } from "@/domain/transfer-rate-options";

import type { CalculatorRateType } from "./format";

export interface RateOption {
    date: string | null;
    type: CalculatorRateType;
    value: number | string | null;
}

export function referenceRates(
    base: string,
    quote: string,
    date: Date,
    tables: { official?: TransferRateTable; eur_reference?: TransferRateTable }
): RateOption[] {
    // The VES row in the EUR reference feed is already bolívares per euro. Crossing it through USD again misprices it.
    const directEuro = base === "EUR" && quote === "VES";
    const lookupBase = directEuro ? "USD" : base;
    const option = (type: CalculatorRateType, table: TransferRateTable | undefined): RateOption => ({
        date: pairRateSource(lookupBase, quote, date, table)?.date ?? null,
        type,
        value: table ? marketRateFor(lookupBase, quote, date, table) : null,
    });
    const official = option("official", directEuro ? tables.eur_reference : tables.official);
    return base === "USD" && quote === "VES" ? [official, option("eur_reference", tables.eur_reference)] : [official];
}
