import { decimalsFor, isPickableCurrency } from "@outlayr/money/currency";
import type { CSSProperties } from "react";

import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { ChangingMoney } from "../changing-money";

export function useAccountsMoney() {
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    return (amount: number, currency: string, sign: "always" | "auto" = "auto") => {
        if (isPickableCurrency(currency) && currency.length === 3) {
            return money(amount, currency, sign);
        }
        // Crypto and other codes Intl does not format as money keep significant decimals.
        const digits = isPickableCurrency(currency) ? decimalsFor(currency) : Math.max(decimalsFor(currency), 8);
        const figure = new Intl.NumberFormat(numberLocale, {
            maximumFractionDigits: digits,
            minimumFractionDigits: 0,
            signDisplay: sign === "always" ? "exceptZero" : "auto",
        }).format(amount);
        return `${figure}\u00A0${currency}`;
    };
}

/** Fades to its next value where Intl writes the currency natively; custom crypto formats swap plainly. */
export function AccountMoney({
    align,
    amount,
    currency,
    sign = "auto",
}: {
    align?: "end" | "start";
    amount: number;
    currency: string;
    sign?: "always" | "auto";
}) {
    const format = useAccountsMoney();
    if (isPickableCurrency(currency) && currency.length === 3) {
        return <ChangingMoney align={align} currency={currency} sign={sign} value={amount} />;
    }
    return <>{format(amount, currency, sign)}</>;
}

/**
 * Band columns cannot grow, so the longest figure sets one size for the whole band: the token size,
 * or smaller when its characters (Geist Mono runs about 0.6em wide) would overflow a column.
 * The band must be an `@container` that sets `--fit-cols` to its column count.
 */
export function fitFigure(texts: readonly string[], max: "figure" | "heading") {
    const style: CSSProperties = {
        "--fit-chars": Math.max(1, ...texts.map((text) => text.length)),
        "--fit-max": `var(--text-app-${max})`,
    };
    return {
        // An arbitrary font size sets no line height, so the figure would inherit the body's 20px and spill.
        className:
            "text-[length:min(var(--fit-max),calc((100cqi/var(--fit-cols)-var(--spacing-app-gutter))/var(--fit-chars)/0.62))] leading-[1.25]",
        style,
    };
}
