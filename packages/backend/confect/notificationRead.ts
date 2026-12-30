import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { generateObject } from "@outlayr/ai/generate";
import type { TextModel } from "@outlayr/ai/model";
import { parseCsvAmount } from "@outlayr/money/csv-read";
import { decimalsFor, isPickableCurrency } from "@outlayr/money/currency";
import * as Effect from "effect/Effect";

import { components } from "../convex/_generated/api";
import { MAX_NAME_LENGTH } from "./lib/ledgerPrompt";
import { MAX_AMOUNT } from "./lib/sanitizeLimits";
import { NotificationRead } from "./notificationRead.spec";
import type { DebtInstallment, ReadResult, ReadStatus } from "./notificationRead.spec";

export const MAX_TEXT_LENGTH = 1000;
/** The drain gives up at 8s and falls back to the on-device parser. */
const REQUEST_TIMEOUT_MS = 7000;

export function failure(status: Exclude<ReadStatus, "ok">): ReadResult {
    return { read: null, status };
}

function buildPrompt(language: string | undefined): string {
    return [
        "This is the text of a phone notification, possibly from a bank, card or payment app.",
        "Decide what it reports: a purchase or payment the user made (purchase), money the user received or a refund (income), a charge that was declined or failed (declined), a cancellation, void or reversal of an earlier charge such as a cancelled card validation, where money was not actually spent (reversal), a debt between the user and a person or lender (debt), or anything else such as a login, a statement, a promotion, an exchange rate or a balance reminder (other).",
        "It is a debt when the text says someone owes money (me debes, te debo, you owe me, I owe you), talks about a loan (préstamo, me prestó, te presté, loan) or pays one installment of a debt (cuota 2 de 6, installment 3 of 12). A purchase split into cuotas at checkout is still a purchase.",
        "The phone owner receives the notification. A name before a quoted message identifies the speaker. Set debt.verb to borrowed when the owner owes money or received a loan, and lent when someone owes the owner.",
        '"Ana: me debes" means "you owe me". The owner owes Ana, so use borrowed. "Ana: te debo" means "I owe you". Ana owes the owner, so use lent. Likewise "te presté" means borrowed and "me prestaste" means lent.',
        "For repayments use paidBack when the owner paid a debt or installment and gotPaidBack when someone repaid the owner. Set debt.installment to the cuota number and total count (of, null when unknown), or null when no cuota is named. Use null for debt on every other kind.",
        "For purchase, income, reversal and debt, read the amount as a plain positive number with a dot for decimals, the ISO 4217 currency code when the text names it or shows a symbol only one currency uses (null for a symbol several currencies share, such as $), and the merchant, sender or person as a short name the user would recognize (no card numbers, no city, no payment processor prefix such as SQ * or SumUp *). The app that posted the notification and the card are never the merchant. The stablecoins Tether and USD Coin use USDT and USDC.",
        "Set person to true when merchant is a private person rather than a business, as in a transfer, mobile payment (pago móvil) or payment app transfer to or from someone. A shop named after a person is a business. Otherwise set it to false.",
        "Use the transaction amount as printed, respecting decimal and grouping marks. Exclude available balances, limits, dates, card digits, reference numbers and installment counts. Use null for missing facts.",
        language ? `The user's language is ${language}.` : "",
    ]
        .filter(Boolean)
        .join("\n");
}

/** `shards: 10` is load-bearing: one unsharded counter throws OCC conflicts. */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
    notificationReadGlobal: { kind: "fixed window", period: HOUR, rate: 3000, shards: 10 },
});

const MAX_INSTALLMENTS = 600;

function cleanInstallment(installment: DebtInstallment | null): DebtInstallment | null {
    if (installment === null || installment.number < 1 || installment.number > MAX_INSTALLMENTS) {
        return null;
    }
    const counted =
        installment.of !== null && installment.of >= installment.number && installment.of <= MAX_INSTALLMENTS;
    return { number: installment.number, of: counted ? installment.of : null };
}

// Keep a decimal intact so 22.99 cannot support 22, 99 or 2299.
export const FIGURE = /(?:\d{1,3}(?:[ '\u2019\u00A0\u202F]\d{3}(?!\d))+|\d+)(?:[.,]\d+)*/gu;
const AMBIGUOUS_GROUP = /^[1-9]\d{0,2}[.,]\d{3}$/;
const IDENTIFIER_BEFORE =
    /(?:\b(?:ref(?:erence|erencia)?|ending(?: in| with)?|terminad[ao] en|(?:card|tarjeta)(?:\s+(?:visa|mastercard|amex|nro))?|(?:cuota|installment)(?:\s+\d+\s+(?:de|of))?)\b\s*[:.#=-]?|[*•x]{2,})\s*$/iu;
const BALANCE_BEFORE =
    /\b(?:balance|available(?: credit)?|saldo(?: disp(?:onible)?)?|disponible|solde|limit|límite)\b\s*(?:is|es)?\s*[:.#=-]?\s*(?:bs\.?|([a-z]{3,4}))?\s*\p{Sc}?\s*$/iu;
const NON_PAYMENT_AFTER =
    /^\s*(?:%|(?:available(?:\s+(?:balance|credit))?|balance|saldo(?:\s+disponible)?|solde|disponible)\b\s*(?:[.!?,;]|$))/iu;

export function printedAmount(text: string, amount: number | null, currency: string | null): number | null {
    if (amount === null || amount <= 0 || amount > MAX_AMOUNT) {
        return null;
    }
    const precision = currency === null ? null : decimalsFor(currency);
    for (const match of text.matchAll(FIGURE)) {
        const [figure] = match;
        const before = text.slice(0, match.index);
        const after = text.slice(match.index + figure.length);
        const balance = BALANCE_BEFORE.exec(before);
        if (
            IDENTIFIER_BEFORE.test(before) ||
            NON_PAYMENT_AFTER.test(after) ||
            (balance && (!balance[1] || isPickableCurrency(balance[1].toUpperCase())))
        ) {
            continue;
        }
        const decimal = figure.lastIndexOf(",") > figure.lastIndexOf(".") ? "," : ".";
        // In "1,250" the mark can group thousands or introduce three decimal places.
        const ambiguous = AMBIGUOUS_GROUP.test(figure);
        if ((!ambiguous || precision === null || precision >= 3) && parseCsvAmount(figure, decimal) === amount) {
            return amount;
        }
        if (
            ambiguous &&
            (precision === null || precision < 3) &&
            parseCsvAmount(figure, decimal === "," ? "." : ",") === amount
        ) {
            return amount;
        }
    }
    return null;
}

export function cleanRead(output: NotificationRead, text: string): NotificationRead {
    const code = output.currency?.trim().toUpperCase() ?? null;
    const currency = code !== null && isPickableCurrency(code) ? code : null;
    const merchant = output.merchant?.trim() ?? "";
    const debt = output.kind === "debt" && output.debt !== null ? output.debt : null;
    return {
        amount: printedAmount(text, output.amount, currency),
        currency,
        debt: debt && { installment: cleanInstallment(debt.installment), verb: debt.verb },
        kind: output.kind === "debt" && debt === null ? "other" : output.kind,
        merchant: merchant !== "" && merchant.length <= MAX_NAME_LENGTH ? merchant : null,
        // Kept without a name too: the phone can still find one in the text.
        ...(output.person === true && { person: true }),
    };
}

/** Exported so tests can inject a fake `TextModel`. */
export const readNotification = Effect.fn("NotificationRead.readNotification")(
    function* readNotification(model: TextModel, text: string, language: string | undefined) {
        const output = yield* generateObject(model, NotificationRead, {
            messages: [{ content: text, role: "user" }],
            system: buildPrompt(language),
            timeout: REQUEST_TIMEOUT_MS,
        });
        const result: ReadResult = { read: cleanRead(output, text), status: "ok" };
        return result;
    },
    Effect.catchTags({
        ModelCallError: ({ reason }) =>
            Effect.succeed(failure(reason === "invalidResponse" ? "invalidResponse" : "providerError")),
    })
);
