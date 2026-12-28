import { isPickableCurrency } from "@outlayr/money/currency";

import { fitsCurrency } from "../emailFiling";
import { FIGURE, printedAmount } from "../notificationRead";
import type { EmailRead } from "./emailRead";

const MARK = String.raw`(?:Bs\.?[ ]?[SFD]?\.?|[A-Z]{3,4}|\p{Sc})`;
const CURRENCY_NAME = "(?:bol[ií]vares|d[oó]lares|dollars|euros|pesos)";
const FEE = new RegExp(
    String.raw`(?<!\p{L})(?:comisi[oó]n(?:es)?|fees?|tarifa|IGTF)(?:\s*(?:de|por|of|:|=|-))?\s*${MARK}?\s*(?:${FIGURE.source})`,
    "giu"
);
const BALANCE = new RegExp(
    String.raw`(?<!\p{L})(?:(?:(?:saldo|cupo) (?:disponible|actual|restante|final)|(?:available|current|remaining) (?:balance|credit))(?!\p{L})|(?:saldo|balance)(?=\s*:))[^\d\n]{0,40}(?:${FIGURE.source})`,
    "giu"
);
// Email tables put the label on one line and its figure, with nothing else, on the next.
const BALANCE_LABEL =
    /^\s*(?:(?:saldo|cupo)(?: (?:disponible|actual|restante|final))?|(?:(?:available|current|remaining) )?balance|(?:available|current|remaining) credit)\s*:?\s*$/iu;
const ONLY_MONEY = new RegExp(
    String.raw`^\s*(?:Bs\.?[ ]?[SFD]?\.?|\p{Sc}|([A-Z]{3}))?\s*(?:${FIGURE.source})\s*(?:Bs\.?|\p{Sc}|${CURRENCY_NAME}|([A-Z]{3}))?\s*$`,
    "u"
);
const CURRENCY_BEFORE = /(?:(?<!\p{L})Bs\.?[ ]?[SFDsfd]?\.?|\p{Sc}|(?<!\p{L})([A-Z]{3,4}))\s*$/u;
const LABEL_BEFORE = /(?<!\p{L})(?:monto|importe|valor|total|amount)(?!\p{L})[^\d\n]{0,20}\n?\s*$/iu;
// In "TDD # 0417 Bs. 12350.75" the mark belongs to the figure after it.
const CURRENCY_AFTER = /^\s*(?:Bs(?!\p{L})|\p{Sc}|([A-Z]{3,4})(?!\p{L}))(?!\.?\s*\d)/u;
const NAMED_AFTER = new RegExp(String.raw`^\s*${CURRENCY_NAME}(?!\p{L})`, "iu");
const DECIMAL = /^(?:\d+|\d{1,3}(?:[., '\u2019\u00A0\u202F]\d{3})+)[.,]\d{2}$/u;

const BOLIVARES = new Set(["BS", "BSD", "BSF", "BSS", "VED", "VEF"]);
const SIGNS = new Map([
    ["€", "EUR"],
    ["£", "GBP"],
    ["euros", "EUR"],
]);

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

/** The currency a mark names, as codes that fit it. Null for a sign several share, such as $, which proves nothing. */
function namedBy(match: RegExpExecArray | null): readonly string[] | null {
    if (match === null || !isCurrency(match)) {
        return null;
    }
    const mark = match[1] ?? match[0].trim();
    if (/^bol|^Bs/iu.test(mark) || BOLIVARES.has(mark)) {
        // Bolivia writes Bs too.
        return ["VES", "BOB"];
    }
    const code = match[1] ?? SIGNS.get(mark.toLowerCase());
    return code === undefined ? null : [code];
}

/** False when the figure's own marks name only other currencies. */
function fitsMark(text: string, start: number, end: number, currency: string): boolean {
    // On its own line only: a word in capitals above or below can spell a currency.
    const before = CURRENCY_BEFORE.exec(
        text
            .slice(Math.max(0, start - 60), start)
            .split("\n")
            .at(-1) ?? ""
    );
    // In "12.00 USD 45.00 EUR" the first mark belongs to the figure in front of it.
    const own = before !== null && !/\d\s*$/u.test(before.input.slice(0, before.index)) ? before : null;
    const [after = ""] = text.slice(end, end + 30).split("\n", 1);
    const named = [own, CURRENCY_AFTER.exec(after), NAMED_AFTER.exec(after)]
        .map(namedBy)
        .filter((codes) => codes !== null)
        .flat();
    return named.length === 0 || named.some((code) => fitsCurrency(code, currency));
}

const printedMoney = (text: string, amount: number | null, currency: string) =>
    printedAmount(
        text.replaceAll(FIGURE, (figure, offset: number, whole: string) =>
            fitsMark(whole, offset, offset + figure.length, currency) ? figure : "#"
        ),
        amount,
        currency
    );

/** Blanks every balance: it is not a movement, and a login alert can print one. */
function withoutBalances(text: string): string {
    const lines = text.replaceAll(BALANCE, "#").split("\n");
    return lines
        .map((line, index) => {
            const [money, ...codes] = ONLY_MONEY.exec(line) ?? [];
            const alone = money !== undefined && codes.every((code) => code === undefined || isPickableCurrency(code));
            return alone && BALANCE_LABEL.test(lines[index - 1] ?? "") ? "#" : line;
        })
        .join("\n");
}

/** Leaves only the figures that can be money, so a reference, code, phone or year never passes for an amount. */
function moneyText(text: string): string {
    return withoutBalances(text).replaceAll(FIGURE, (figure, offset: number, whole: string) =>
        DECIMAL.test(figure) || isMarked(whole, offset, offset + figure.length) ? figure : "#"
    );
}

/** `marked` when some figure sits next to a currency or an amount label, `bare` when one only looks like money. */
export function amountsIn(text: string): "bare" | "marked" | "none" {
    const moved = withoutBalances(text);
    const figures = [...moved.matchAll(FIGURE)];
    if (figures.some(({ 0: figure, index }) => isMarked(moved, index, index + figure.length))) {
        return "marked";
    }
    return figures.some(([figure]) => DECIMAL.test(figure)) ? "bare" : "none";
}

function checkedMoney(money: EmailRead["money"], text: string): EmailRead["money"] {
    if (money === null) {
        return null;
    }
    const code = money.currency.replaceAll(/[\s.]/gu, "").toUpperCase();
    const currency = BOLIVARES.has(code) ? "VES" : code;
    const amount = isPickableCurrency(currency) ? printedMoney(text, money.amount, currency) : null;
    return amount === null ? null : { amount, currency };
}

/** Blanks every figure that no fee label introduces. */
function labelledFees(text: string): string {
    const labels = [...text.matchAll(FEE)].map(({ 0: label, index }) => ({ from: index, to: index + label.length }));
    return text.replaceAll(FIGURE, (figure, offset: number) =>
        labels.some(({ from, to }) => offset >= from && offset < to) ? figure : "#"
    );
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
        // The amount again is a fee only where a label says so.
        fee:
            money === null
                ? null
                : printedMoney(
                      output.fee === money.amount ? labelledFees(figures) : figures,
                      output.fee,
                      money.currency
                  ),
        money,
        received,
    };
}
