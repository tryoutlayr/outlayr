import { isPickableCurrency, isUsdValued } from "@outlayr/money/currency";
import { utcDateString } from "@outlayr/money/dates";
import { roundMoney } from "@outlayr/money/round";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { ReceiptDraft, ReceiptItem } from "@/lib/cloud-ai";

import { pendingCategoryFor } from "./category-presets";
import type { PendingCategory } from "./category-presets";
import { minorUnitsFor } from "./money";
import { foldName, spokenDateToLocal, uniqueMatch } from "./voice-entry";
import type { AccountCandidate, CategoryCandidate } from "./voice-entry";

export interface ResolvedReceipt {
    accountId: string | null;
    accountUnresolved: boolean;
    amount: number;
    categoryId: string | null;
    categoryUnresolved: boolean;
    currency: string;
    currencySource: "printed" | "inferred";
    /** The receipt printed a code the ledger cannot price; `currency` is the ledger's as a stand-in. */
    currencyUnresolved: boolean;
    date: Date;
    domain: string | null;
    income: boolean;
    items: ReceiptItem[];
    merchant: string;
    pendingCategory: PendingCategory | null;
    paymentMethod: string | null;
    subtotal: number | null;
    tax: number | null;
    tip: number | null;
}

interface ResolveArgs {
    accounts: readonly AccountCandidate[];
    accountsOmitted?: boolean;
    categoriesOmitted?: boolean;
    categories: readonly CategoryCandidate[];
    currency: string;
    draft: ReceiptDraft;
    now: Date;
    zone?: LedgerZone;
}

function roundLine(value: number | null, currency: string): number | null {
    return value === null ? null : roundMoney(value, minorUnitsFor(currency));
}

const CASH_WORDS = new Set(["cash", "efectivo", "dinheiro", "espèces", "especes", "bargeld"]);
const CASH_FILLER = new Set(["bs", "en", "in", "paid", "pago", "pagado"]);
const CASH_WORD = new RegExp(`(?<!\\p{L})(?:${[...CASH_WORDS].join("|")})(?!\\p{L})(?!\\s*app)`, "iu");

// Only cash, currency and "paid in" words, no card digits: "Cash and Debit" or "Cash / 4242" is a split.
function cashOnly(paymentMethod: string): boolean {
    if (/[\p{Nd}•*]/u.test(paymentMethod)) {
        return false;
    }
    const words = paymentMethod.toLowerCase().match(/\p{L}+/gu) ?? [];
    return (
        words.some((word) => CASH_WORDS.has(word)) &&
        words.every((word) => CASH_WORDS.has(word) || CASH_FILLER.has(word) || isPickableCurrency(word.toUpperCase()))
    );
}

// The model names accounts only from a bank, card or last digits, so a cash line lands on the one cash account here.
function cashAccount(
    accounts: readonly AccountCandidate[],
    paymentMethod: string | null,
    currency: string
): AccountCandidate | null {
    if (paymentMethod === null || !cashOnly(paymentMethod)) {
        return null;
    }
    const cash = accounts.filter((candidate) => CASH_WORD.test(candidate.name));
    const pool = cash.length > 1 ? cash.filter((candidate) => candidate.currency === currency) : cash;
    return pool.length === 1 ? (pool[0] ?? null) : null;
}

export function resolveReceipt({
    accounts,
    accountsOmitted = false,
    categories,
    categoriesOmitted = false,
    currency,
    draft,
    now,
    zone = DEVICE_ZONE,
}: ResolveArgs): ResolvedReceipt {
    const paid = draft.currency ?? currency;
    const sameKind = categories.filter((candidate) => candidate.income === draft.income);
    const proposed = draft.categoryName;
    const category = uniqueMatch(sameKind, proposed, (candidate) => candidate.name);
    const known = (name: string) =>
        sameKind.some((candidate) => candidate.name !== null && foldName(candidate.name) === foldName(name));
    const pendingCategory =
        proposed !== null && category === null && !categoriesOmitted && !known(proposed)
            ? pendingCategoryFor(proposed, draft.parentCategoryName ?? null)
            : null;
    const account =
        draft.accountName === null
            ? cashAccount(accounts, draft.paymentMethod, paid)
            : uniqueMatch(accounts, draft.accountName, (candidate) => candidate.name);
    return {
        accountId: account?.id ?? null,
        accountUnresolved: account === null && (draft.accountName !== null || accountsOmitted),
        amount: roundMoney(draft.total, minorUnitsFor(paid)),
        categoryId: category?.id ?? null,
        categoryUnresolved: categoriesOmitted,
        currency: paid,
        currencySource: draft.currencySource,
        currencyUnresolved: draft.currencyUnresolved,
        date: spokenDateToLocal(draft.date, now, zone),
        domain: draft.domain,
        income: draft.income,
        items: draft.items.map((item) => ({ ...item, price: roundMoney(item.price, minorUnitsFor(paid)) })),
        merchant: draft.merchant,
        paymentMethod: draft.paymentMethod,
        pendingCategory,
        subtotal: roundLine(draft.subtotal, paid),
        tax: roundLine(draft.tax, paid),
        tip: roundLine(draft.tip, paid),
    };
}

export function savableReceipt(
    receipt: ResolvedReceipt
): { categoryId: string | null; pendingCategory: PendingCategory | null } | null {
    const named = receipt.merchant.trim().length > 0;
    const placed = !(receipt.accountUnresolved || receipt.categoryUnresolved || receipt.currencyUnresolved);
    const filed = receipt.categoryId !== null || receipt.pendingCategory !== null;
    if (!filed || receipt.amount <= 0 || !named || !placed) {
        return null;
    }
    return { categoryId: receipt.categoryId, pendingCategory: receipt.pendingCategory };
}

export function formatQuantity(quantity: number): string {
    return String(Math.round(quantity * 1000) / 1000);
}

export interface Conversion {
    amount: number;
    /** How many units of the ledger's currency one unit of the receipt's buys. */
    rate: number;
}

function usableRate(rate: number | null): rate is number {
    return rate !== null && Number.isFinite(rate) && rate > 0;
}

export function conversionOf(receipt: ResolvedReceipt, ledgerCurrency: string, rates: RateTable): Conversion | null {
    if (receipt.currency === ledgerCurrency) {
        return null;
    }
    const dateKey = utcDateString(receipt.date.getTime());
    const perUsdPaid = isUsdValued(receipt.currency) ? 1 : rates.get(receipt.currency, dateKey);
    const perUsdLedger = isUsdValued(ledgerCurrency) ? 1 : rates.get(ledgerCurrency, dateKey);
    if (!(usableRate(perUsdPaid) && usableRate(perUsdLedger))) {
        return null;
    }
    const rate = perUsdLedger / perUsdPaid;
    return {
        amount: roundMoney(receipt.amount * rate, minorUnitsFor(ledgerCurrency)),
        rate,
    };
}
