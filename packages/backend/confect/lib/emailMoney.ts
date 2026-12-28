import { isPickableCurrency } from "@outlayr/money/currency";

import { FIGURE, printedAmount } from "../notificationRead";
import type { EmailRead } from "./emailRead";

const MARK = String.raw`(?:Bs\.?[ ]?[SFD]?\.?|[A-Z]{3,4}|\p{Sc})`;
const FEE = new RegExp(
    String.raw`(?<!\p{L})(?:comisi[oó]n(?:es)?|fees?|tarifa|IGTF)(?:\s*(?:de|por|of|:|=|-))?\s*${MARK}?\s*(?:${FIGURE.source})`,
    "giu"
);
const BALANCE = new RegExp(
    String.raw`(?<!\p{L})(?:(?:saldo|cupo) (?:disponible|actual|restante|final)|(?:available|current|remaining) (?:balance|credit))(?!\p{L})[^\d\n]{0,40}(?:${FIGURE.source})`,
    "giu"
);
const CURRENCY_BEFORE = /(?:(?<!\p{L})Bs\.?[ ]?[SFDsfd]?\.?|\p{Sc}|(?<!\p{L})([A-Z]{3,4}))\s*$/u;
const LABEL_BEFORE = /(?<!\p{L})(?:monto|importe|valor|total|amount)(?!\p{L})[^\d\n]{0,20}\n?\s*$/iu;
// In "TDD # 0417 Bs. 12350.75" the mark belongs to the figure after it.
const CURRENCY_AFTER = /^\s*(?:Bs(?!\p{L})|\p{Sc}|([A-Z]{3,4})(?!\p{L}))(?!\.?\s*\d)/u;
const NAMED_AFTER = /^\s*(?:bol[ií]vares|d[oó]lares|dollars|euros|pesos)(?!\p{L})/iu;
const DECIMAL = /^(?:\d+|\d{1,3}(?:[., '\u2019\u00A0\u202F]\d{3})+)[.,]\d{2}$/u;

const isCurrency = (match: RegExpExecArray | null) =>
    match !== null && (match[1] === undefined || isPickableCurrency(match[1]));

function isMarked(text: string, start: number, end: number): boolean {
    const before = text.slice(Math.max(0, start - 60), start);
    const after = text.slice(end, end + 30);
    return (
        isCurrency(CURRENCY_BEFORE.exec(before)) ||
        LABEL_BEFORE.test(before) ||
        isCurrency(CURRENCY_AFTER.exec(after)) ||
        NAMED_AFTER.test(after)
    );
}

/** Leaves only the figures that can be money, so a reference, code, phone or year never passes for an amount. */
function moneyText(text: string): string {
    return text
        .replaceAll(BALANCE, "#")
        .replaceAll(FIGURE, (figure, offset: number, whole: string) =>
            DECIMAL.test(figure) || isMarked(whole, offset, offset + figure.length) ? figure : "#"
        );
}

/** `marked` when some figure sits next to a currency or an amount label, `bare` when one only looks like money. */
export function amountsIn(text: string): "bare" | "marked" | "none" {
    const figures = [...text.matchAll(FIGURE)];
    if (figures.some(({ 0: figure, index }) => isMarked(text, index, index + figure.length))) {
        return "marked";
    }
    return figures.some(([figure]) => DECIMAL.test(figure)) ? "bare" : "none";
}

const BOLIVARES = new Set(["BS", "BSD", "BSF", "BSS", "VED", "VEF"]);

function checkedMoney(money: EmailRead["money"], text: string): EmailRead["money"] {
    if (money === null) {
        return null;
    }
    const code = money.currency.replaceAll(/[\s.]/gu, "").toUpperCase();
    const currency = BOLIVARES.has(code) ? "VES" : code;
    const amount = isPickableCurrency(currency) ? printedAmount(text, money.amount, currency) : null;
    return amount === null ? null : { amount, currency };
}

/** The model's amounts, each kept only when the text prints it as one. */
export function checkedAmounts(
    output: Pick<EmailRead, "fee" | "kind" | "money" | "received">,
    document: string
): Pick<EmailRead, "fee" | "money" | "received"> {
    const figures = moneyText(document);
    const withoutFees = figures.replaceAll(FEE, "#");
    const printed = checkedMoney(output.money, withoutFees);
    const received = output.kind === "exchange" ? checkedMoney(output.received, withoutFees) : null;
    // One currency on both sides is the arriving amount repeated, not what left.
    const money = received !== null && printed?.currency === received.currency ? null : printed;
    return {
        fee: money === null ? null : printedAmount(figures, output.fee, money.currency),
        money,
        received,
    };
}
