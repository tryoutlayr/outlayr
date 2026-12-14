import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import * as BigDecimal from "effect/BigDecimal";

import type { CalculatorRateQuote } from "@/domain/calculator";
import { currencySymbol, formatAmount, formatFixed, numberLocale, symbolPrefix } from "@/domain/money";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

export type CalculatorRateType = "custom" | "eur_reference" | "official";

export const RATE_DECIMALS = 10;

function rateFigureParts(value: number | string) {
    const decimal = BigDecimal.fromStringUnsafe(String(value));
    const text = BigDecimal.format(BigDecimal.round(decimal, { mode: "half-even", scale: RATE_DECIMALS }));
    const [whole = "0", fraction = ""] = text.split(".");
    return { fraction: fraction.padEnd(2, "0"), whole };
}

function formatRateFigure(value: number | string, language: Language) {
    const { fraction, whole } = rateFigureParts(value);
    return `${formatFixed(Number(whole), 0, language)}${numberLocale(language).decimal}${fraction}`;
}

/** Shared and copied amounts get pasted into bank apps, which reject group separators and a comma decimal. */
export function plainAmountText(value: number, code: string): string {
    const decimals = decimalsFor(code);
    const symbol = symbolPrefix(currencySymbol(code)).replace("\u00A0", " ");
    return `${value < 0 ? "-" : ""}${symbol}${roundMoney(Math.abs(value), decimals).toFixed(decimals)}`;
}

/** `formatAmount` drops a sign, which a subtraction can leave on the screen. */
export function calculatorAmountText(value: number, code: string, language: Language): string {
    return `${value < 0 ? "-" : ""}${formatAmount(Math.abs(value), code, true, language)}`;
}

/** A rate with its quote symbol, at enough decimals for a small inverse rate to keep its significant digits. */
export function rateValueText(value: number | string, code: string, language: Language): string {
    return `${symbolPrefix(currencySymbol(code))}${formatRateFigure(value, language)}`;
}

export function rateLineText(base: string, quote: string, value: number | string, language: Language): string {
    return `1 ${base} = ${rateValueText(value, quote, language)}`;
}

export function rateTypeKey(type: CalculatorRateType, base: string, quote: string) {
    switch (type) {
        case "official": {
            return quote === "VES" && (base === "USD" || base === "EUR")
                ? ("calculator.rate.type.official" as const)
                : ("transaction.rate.official" as const);
        }
        case "eur_reference": {
            return "calculator.rate.type.eurReference" as const;
        }
        default: {
            return "calculator.rate.type.custom" as const;
        }
    }
}

/** Plain numbers, like `plainAmountText`, since it rides along in the shared text. */
export function conversionLine(
    t: TranslateFn,
    input: { amount: number; code: string; rate: CalculatorRateQuote }
): string {
    const { fraction, whole } = rateFigureParts(input.rate.value);
    return t("calculator.share.conversion", {
        amount: roundMoney(input.amount, decimalsFor(input.code)).toFixed(decimalsFor(input.code)),
        base: input.rate.base,
        code: input.code,
        rate: `${whole}.${fraction} ${input.rate.quote}`,
    });
}
