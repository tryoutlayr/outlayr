import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { generateObject } from "@outlayr/ai/generate";
import type { TextModel } from "@outlayr/ai/model";
import { imagePart } from "@outlayr/ai/parts";
import { decimalsFor } from "@outlayr/money/currency";
import type { UserIdentity } from "convex/server";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import { ActionCtx, MutationRunner } from "./_generated/services";
import { withinCaptureAllowance } from "./lib/captures";
import { CATEGORY_RULES, placeCategory } from "./lib/categoryChoice";
import {
    encodePromptData,
    CURRENCY_PATTERN,
    clampDate,
    draftCurrency,
    normalizeDomain,
    pickKnown,
    promptCategories,
    trimTo,
} from "./lib/ledgerPrompt";
import type { LedgerContext } from "./lib/ledgerPrompt";
import { refsTo } from "./lib/refsTo";
import { MAX_AMOUNT } from "./lib/sanitizeLimits";
import type { CaptureAttempt, ReceiptDraft, ReceiptItem, ScanResult, ScanStatus } from "./receiptScan.spec";
import receiptScanSpec from "./receiptScan.spec";

const refs = refsTo({ receiptScan: receiptScanSpec });

const MAX_MERCHANT_LENGTH = 80;
const MAX_ITEM_NAME_LENGTH = 80;
const MAX_PAYMENT_LENGTH = 40;
export const MAX_ITEMS = 60;
const MAX_PAST_DAYS = 366 * 3;
// Under the client's 30s abort.
export const REQUEST_TIMEOUT_MS = 22_000;

export function failure(status: Exclude<typeof ScanStatus.Type, "ok">): typeof ScanResult.Type {
    return { receipt: null, status };
}

/** Only the JSON shape: the model's output stays untrusted until `normalizeDraft`. */
export const ModelOutput = Schema.Struct({
    accountName: Schema.NullOr(Schema.String),
    cashTendered: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    categoryName: Schema.NullOr(Schema.String),
    change: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    currency: Schema.NullOr(Schema.String),
    currencyPrinted: Schema.Boolean,
    date: Schema.NullOr(Schema.String),
    domain: Schema.NullOr(Schema.String),
    found: Schema.Boolean,
    items: Schema.Array(
        Schema.Struct({
            name: Schema.String,
            price: Schema.NullOr(Schema.Finite),
            quantity: Schema.NullOr(Schema.Finite),
        })
    ),
    kind: Schema.Literals(["expense", "refund"]),
    merchant: Schema.NullOr(Schema.String),
    parentCategoryName: Schema.optionalKey(Schema.NullOr(Schema.String)),
    paymentMethod: Schema.NullOr(Schema.String),
    subtotal: Schema.NullOr(Schema.Finite),
    tax: Schema.NullOr(Schema.Finite),
    tip: Schema.NullOr(Schema.Finite),
    total: Schema.NullOr(Schema.Finite),
});

export type ModelOutput = typeof ModelOutput.Type;

// Unsharded, a global counter is one hot document that throws OCC write conflicts under concurrency.
export const rateLimiter = new RateLimiter(components.rateLimiter, {
    receiptScanGlobal: {
        kind: "fixed window",
        period: HOUR,
        rate: 1000,
        shards: 10,
    },
});

const RECEIPT_INSTRUCTIONS = [
    "Read one receipt, invoice or bill in the image. The accompanying JSON describes the ledger.",
    'If there is no purchase document or its final amount is unreadable or ambiguous, return found false, kind "expense", currencyPrinted false, items [] and null for all other fields. Otherwise return found true.',
    'merchant is the issuing business in its brand spelling ("Mercadona"), without legal suffix, address or tax id. It is never a tax authority, fiscal printer mark or billing software ("SENIAT", "SAT", "DIAN") printed on the document; take the business named beside the issuer tax id. Keep merchant and item names in their original language.',
    'domain is its bare web hostname ("carrefour.es") only when confident for that merchant and region, otherwise null.',
    "date is the printed purchase date as YYYY-MM-DD, or null. Use today to resolve a two-digit year without dating a receipt in the future.",
    "total is the positive final amount charged or refunded in major units, after discounts, tax, actual tip and rounding. Read local separators (1.234,56 means 1234.56). Exclude subtotals, suggested tips, cash tendered, change, prior balances and exchange-rate examples. Never sum visible items to fill a missing total. Copy printed subtotal, tax and tip separately or use null.",
    "Only for a single cash payment with both figures printed in the same currency, copy cashTendered and change separately and check their difference against total. Otherwise leave both null.",
    'Use the currency of that total for every amount. Prefer its printed code over a symbol, conversion or the ledger currency. Return an ISO 4217 code, USDT or USDC. Set currencyPrinted true only for a literal code beside the amount or labeling its column. For symbols use the merchant country first and regionCode only to break a tie ("$" can be pesos). Use null if unknown. Never convert.',
    `items are the purchased lines in printed order: name as printed (trimmed, without codes and without the quantity that opens the line), quantity (1 when none is printed) and price as the LINE total in the receipt's currency, quantity included. Never include subtotal, tax, tip, discount, total, payment or change lines as items. At most ${MAX_ITEMS} items; a longer receipt keeps its first ${MAX_ITEMS}.`,
    'paymentMethod is how it was paid as printed, in at most 4 words ("Visa •••• 4242", "Cash", "Apple Pay"); null when not printed.',
    'kind is "refund" only for a return or refund slip where money came back to the person; otherwise "expense".',
    "Use the merchant and items to choose from categoryTree.",
    ...CATEGORY_RULES,
    "Use accountName verbatim from accounts only if the payment line identifies a single account by bank, card or last digits. For ambiguous or absent matches use null.",
].join("\n");

function moneyLine(value: number | null): number | null {
    return value !== null && Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT ? value : null;
}

// The number needs a space or an x after it, so "2% Milk" keeps its 2.
const LEADING_QUANTITY = /^(\d+(?:[.,]\d+)?)(?:\s*[x×]\s*|\s+)(?=\S)/u;

// Only when it matches the reported quantity, so the review does not read "2× 2 Leche".
function nameWithoutQuantity(name: string, quantity: number): string {
    const match = LEADING_QUANTITY.exec(name);
    if (!match?.[1]) {
        return name;
    }
    const printed = Number.parseFloat(match[1].replace(",", "."));
    const rest = name.slice(match[0].length).trim();
    return printed === quantity && rest.length > 0 ? rest : name;
}

export function normalizeItems(items: ModelOutput["items"]): (typeof ReceiptItem.Type)[] {
    const kept: (typeof ReceiptItem.Type)[] = [];
    for (const item of items) {
        const quantity =
            item.quantity !== null && Number.isFinite(item.quantity) && item.quantity > 0
                ? Math.round(item.quantity * 1000) / 1000
                : 1;
        const trimmed = trimTo(item.name, MAX_ITEM_NAME_LENGTH);
        const name = trimmed === null ? null : nameWithoutQuantity(trimmed, quantity);
        const price = moneyLine(item.price);
        if (name === null || price === null) {
            continue;
        }
        kept.push({ name, price, quantity });
        if (kept.length === MAX_ITEMS) {
            break;
        }
    }
    return kept;
}

export function normalizeDraft(output: ModelOutput, args: LedgerContext): typeof ReceiptDraft.Type | null {
    const { total } = output;
    if (!(output.found && total != null && Number.isFinite(total) && total > 0 && total <= MAX_AMOUNT)) {
        return null;
    }
    const { currency, unresolved: currencyUnresolved } = draftCurrency(output.currency, args.currency);
    const { cashTendered, change } = output;
    // Split payments and change in another currency cannot establish a cash-only total.
    const method = output.paymentMethod ?? "";
    const split =
        /\b(?:split|mixto|mixta)\b/iu.test(method) ||
        (/\b(?:cash|efectivo|dinheiro|espèces|bargeld)\b/iu.test(method) &&
            /\b(?:visa|mastercard|amex|zelle|ebt|card|tarjeta|cartão|carte|karte|debit|credit|débito|crédito|transferencia|pago móvil|apple pay|google pay)\b/iu.test(
                method
            ));
    if (cashTendered != null && change != null && !split && change <= cashTendered) {
        const scale = 10 ** decimalsFor(currency ?? args.currency);
        if (
            moneyLine(cashTendered) === null ||
            moneyLine(change) === null ||
            Math.round(cashTendered * scale) - Math.round(change * scale) !== Math.round(total * scale)
        ) {
            return null;
        }
    }
    const category = placeCategory(args.categoryTree, {
        categoryName: output.categoryName,
        parentCategoryName: output.parentCategoryName,
    });
    return {
        accountName: pickKnown(output.accountName, args.accounts),
        categoryName: category.categoryName,
        currency,
        currencySource:
            output.currencyPrinted && CURRENCY_PATTERN.test(output.currency?.trim().toUpperCase() ?? "")
                ? "printed"
                : "inferred",
        currencyUnresolved,
        date: clampDate(output.date, args.today, MAX_PAST_DAYS, 0),
        domain: normalizeDomain(output.domain),
        income: output.kind === "refund",
        items: normalizeItems(output.items),
        merchant: trimTo(output.merchant, MAX_MERCHANT_LENGTH) ?? "",
        parentCategoryName: category.parentCategoryName,
        paymentMethod: trimTo(output.paymentMethod, MAX_PAYMENT_LENGTH),
        subtotal: moneyLine(output.subtotal),
        tax: moneyLine(output.tax),
        tip: moneyLine(output.tip),
        total,
    };
}

export const readReceipt = Effect.fn("ReceiptScan.readReceipt")(
    function* readReceipt(model: TextModel, image: ArrayBuffer, context: LedgerContext) {
        const { accounts, categoryTree, currency, language, regionCode, today } = context;
        const ledger = encodePromptData({
            accounts,
            categoryTree: promptCategories(categoryTree),
            currency,
            language,
            regionCode,
            today,
        });
        const output = yield* generateObject(model, ModelOutput, {
            messages: [
                {
                    content: [imagePart(image, "image/jpeg"), { content: ledger, type: "text" }],
                    role: "user",
                },
            ],
            system: RECEIPT_INSTRUCTIONS,
            timeout: REQUEST_TIMEOUT_MS,
        });
        const receipt = normalizeDraft(output, context);
        return receipt === null ? failure("unclear") : { receipt, status: "ok" as const };
    },
    Effect.catchTags({
        ModelCallError: ({ reason }) =>
            Effect.succeed(failure(reason === "invalidResponse" ? "invalidResponse" : "providerError")),
    })
);

export const admitScan = Effect.fn("ReceiptScan.admitScan")(function* admitScan(
    caller: Pick<UserIdentity, "subject" | "tokenIdentifier">,
    attempt: CaptureAttempt
) {
    const { runMutation } = yield* MutationRunner;
    yield* withinCaptureAllowance(yield* ActionCtx, caller, {
        admit: runMutation(refs.internal.receiptScan.admit, attempt),
        burst: "receiptScan",
    });
});
