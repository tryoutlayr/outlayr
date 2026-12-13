import { decimalsFor } from "@outlayr/money/currency";

import type { CalculatorRateQuote } from "@/domain/calculator";
import { currencySymbol, formatAmount, formatFixed, symbolPrefix } from "@/domain/money";
import { formatRateFigure } from "@/domain/transaction-entry-rate";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

export type CalculatorRateType = "custom" | "eur_reference" | "official";

/** `formatAmount` drops a sign, which a subtraction can leave on the screen. */
export function calculatorAmountText(value: number, code: string, language: Language): string {
    return `${value < 0 ? "-" : ""}${formatAmount(Math.abs(value), code, true, language)}`;
}

/** A rate with its quote symbol, at enough decimals for a small inverse rate to keep its significant digits. */
export function rateValueText(value: number, code: string, language: Language): string {
    return `${symbolPrefix(currencySymbol(code))}${formatRateFigure(value, language)}`;
}

export function rateLineText(base: string, quote: string, value: number, language: Language): string {
    return `1 ${base} = ${rateValueText(value, quote, language)}`;
}

export function rateTypeKey(type: CalculatorRateType, quote: string) {
    switch (type) {
        case "official": {
            return quote === "VES"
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

export function conversionLine(
    t: TranslateFn,
    language: Language,
    input: { amount: number; code: string; rate: CalculatorRateQuote }
): string {
    return t("calculator.share.conversion", {
        amount: formatFixed(input.amount, decimalsFor(input.code), language),
        base: input.rate.base,
        code: input.code,
        rate: `${formatRateFigure(input.rate.value, language)} ${input.rate.quote}`,
    });
}
