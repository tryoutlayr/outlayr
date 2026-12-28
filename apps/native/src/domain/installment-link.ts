import { toAccountKind } from "@outlayr/money/account-kind";
import { EVERY_ORDER, MAX_INSTALLMENT_COUNT } from "@outlayr/money/installment-draft";
import type { SaidTerms } from "@outlayr/money/installment-start";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { Href } from "expo-router";

import type { OpenScreen } from "@/lib/cloud-ai";

import { spokenDateToLocal, uniqueMatch } from "./voice-entry";

const PLAIN_DECIMAL = /^\d+(?:\.\d+)?$/;

type Param = string | string[] | undefined;

export type TermParams = Partial<Record<"count" | "each" | "every" | "upfront" | "upfrontShare", string | string[]>>;

export function singleParam(value: Param) {
    return Array.isArray(value) ? undefined : value;
}

function decimalParam(value: Param) {
    const text = singleParam(value);
    const read = text !== undefined && PLAIN_DECIMAL.test(text) ? Number(text) : undefined;
    return read !== undefined && Number.isFinite(read) ? read : undefined;
}

export function amountParam(value: Param) {
    const amount = decimalParam(value);
    return amount !== undefined && amount > 0 ? amount : undefined;
}

function upfrontIn({ upfront, upfrontShare }: TermParams): SaidTerms["upfront"] {
    const share = decimalParam(upfrontShare);
    if (share !== undefined && share > 0 && share < 1) {
        return { share };
    }
    const amount = decimalParam(upfront);
    return amount === undefined ? undefined : { amount };
}

/** A link can carry anything, so what the plan could not hold is left to its defaults. */
export function readTermParams(params: TermParams): SaidTerms {
    const count = decimalParam(params.count);
    const each = amountParam(params.each);
    const every = EVERY_ORDER.find((option) => option === params.every);
    const upfront = upfrontIn(params);
    return {
        ...(count !== undefined &&
            Number.isInteger(count) &&
            count >= 1 &&
            count <= MAX_INSTALLMENT_COUNT && { count }),
        ...(each !== undefined && { each }),
        ...(every !== undefined && { every }),
        ...(upfront !== undefined && { upfront }),
    };
}

export interface SpokenLedger {
    accounts: readonly { currency: string; id: string; kind?: string | null; name: string }[];
    categories: readonly { id: string; income: boolean; name: string | null }[];
    now: Date;
    zone: LedgerZone;
}

/** The new purchase sheet with what Ori heard. The sheet asks for whatever is missing here. */
export function saidPurchaseHref(
    accountName: string | null,
    purchase: NonNullable<OpenScreen["purchase"]>,
    { accounts, categories, now, zone }: SpokenLedger
) {
    const { amount, categoryName, count, currency, date, each, every, name, upfront } = purchase;
    // A bank account and its card often share a name, and only the card takes installments.
    const owed = accounts.filter(({ kind }) => toAccountKind(kind) === "liability");
    const account = uniqueMatch(owed, accountName, (candidate) => candidate.name, { loose: true });
    const spent = categories.filter(({ income }) => !income);
    const category = uniqueMatch(spent, categoryName, (candidate) => candidate.name);
    const said = {
        accountId: account?.id,
        amount,
        categoryId: category?.id,
        count,
        currency,
        day: date === null ? null : spokenDateToLocal(date, now, zone).getTime(),
        each,
        every,
        name,
        ...upfrontParams(upfront),
    };
    return {
        params: Object.fromEntries(
            Object.entries(said)
                .filter(([, value]) => value !== null && value !== undefined)
                .map(([key, value]) => [key, String(value)])
        ),
        pathname: "/installments/new",
    } as const satisfies Href;
}

function upfrontParams(upfront: NonNullable<OpenScreen["purchase"]>["upfront"]) {
    if (upfront === null) {
        return {};
    }
    return "share" in upfront ? { upfrontShare: upfront.share } : { upfront: upfront.amount };
}
