import { useDatabase } from "@/contexts/local-data-context";
import { useTransferRates } from "@/data/transfer-rates";
import { useNow } from "@/data/use-now";
import type { CalculatorRateQuote } from "@/domain/calculator";

import type { CalculatorRateType } from "./format";
import { referenceRates } from "./rates";

export interface RateState {
    base: string;
    customRate: string | null;
    quote: string;
    type: CalculatorRateType;
}

export function defaultRate(top: string, bottom: string): RateState {
    const reverse = top === "VES";
    return { base: reverse ? bottom : top, customRate: null, quote: reverse ? top : bottom, type: "official" };
}

export function useCalculatorRates(rate: RateState) {
    const db = useDatabase();
    const now = useNow();
    const rateTables = useTransferRates(db, [rate.base, rate.quote], ["official", "eur_reference"]);
    const rateOptions = referenceRates(rate.base, rate.quote, new Date(now), rateTables);
    rateOptions.push({ date: null, type: "custom", value: rate.customRate });

    const selected = rateOptions.find((option) => option.type === rate.type);
    const rateValue = selected?.value ?? null;
    const quote: CalculatorRateQuote | null =
        rateValue === null ? null : { base: rate.base, quote: rate.quote, value: rateValue };
    return { rateOptions, rateValue, quote, sourceDate: selected?.date ?? null };
}
