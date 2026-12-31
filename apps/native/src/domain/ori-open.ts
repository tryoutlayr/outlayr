import * as Schema from "effect/Schema";
import type { Href } from "expo-router";

import type { OpenScreen } from "@/lib/cloud-ai";

import { BALANCES_ACCOUNTS, BALANCES_CATEGORIES } from "./balances";
import { newId } from "./ids";
import { saidPurchaseHref } from "./installment-link";
import type { SpokenLedger } from "./installment-link";
import { paywallHref } from "./paywall-trigger";
import { uniqueMatch } from "./voice-entry";

const HREF = {
    account: BALANCES_ACCOUNTS,
    accounts: BALANCES_ACCOUNTS,
    banks: "/settings/integrations/banks",
    budgets: BALANCES_CATEGORIES,
    calculator: "/calculator",
    categories: "/settings/categories",
    debts: "/debts",
    deleted: "/settings/deleted",
    erase: "/settings/erase",
    exchange: { params: { exchange: "1" }, pathname: "/transactions/transfers/create" },
    export: "/settings/export",
    goals: "/goals",
    import: "/import",
    insights: "/insights",
    installments: "/installments",
    invite: "/settings/invite",
    newInstallments: "/installments/new",
    notifications: "/settings/notifications",
    plan: paywallHref("settings"),
    profile: "/settings/account",
    recap: "/recap",
    restore: "/settings/restore",
    search: "/search",
    settings: "/settings",
    sync: "/settings/sync",
    upcoming: "/settings/upcoming",
} as const satisfies Record<OpenScreen["screen"], Href>;

/** From Settings no chat screen waits behind the list, so the chat picked there has to open one. */
export const ORI_CHATS_FROM_SETTINGS = "/transactions/ori-chats?from=settings" satisfies Href;

/** Ask Ori starts quietly. Only Dictate opens the microphone. */
export const DICTATE = "/transactions/dictate";
export const ORI_FROM_ADD = { params: { from: "add" }, pathname: "/transactions/voice" } as const satisfies Href;
export const ORI_FROM_CHATS = { params: { from: "chats" }, pathname: "/transactions/voice" } as const satisfies Href;

export type OriAbout = { kind: "short" } | { kind: "charge" | "installment" | "account" | "budget"; id: string };

let handoff: { token: string; text: string } | null = null;

export function oriFromDictation(text: string) {
    const token = newId();
    handoff = { token, text };
    return { pathname: "/transactions/voice", params: { from: "dictate", token } } as const satisfies Href;
}

export function handedOffWords(token?: string) {
    return handoff && token === handoff.token ? handoff.text : "";
}

export function clearHandedOffWords(token?: string) {
    if (handoff?.token === token) {
        handoff = null;
    }
}

export type OriParams = Partial<Record<"token" | "from" | "about" | "aboutId" | "notice", string>>;

export function oriNoticeHref(about: OriAbout, notice: string) {
    return {
        pathname: "/transactions/voice",
        params: {
            from: "notice",
            about: about.kind,
            ...("id" in about && { aboutId: about.id }),
            notice,
        },
    } satisfies Href;
}

const isId = Schema.is(Schema.NonEmptyString);

export function noticeAbout({ from, about, aboutId }: OriParams): OriAbout | undefined {
    if (from !== "notice") {
        return undefined;
    }
    if (about === "short" && aboutId === undefined) {
        return { kind: "short" };
    }
    if (!isId(aboutId) || aboutId !== aboutId.trim()) {
        return undefined;
    }
    if (about === "charge" || about === "installment" || about === "account" || about === "budget") {
        return { kind: about, id: aboutId };
    }
    return undefined;
}

const QUIET: readonly (string | undefined)[] = [
    ORI_FROM_ADD.params.from,
    ORI_FROM_CHATS.params.from,
    "notice",
    "dictate",
];

export function oriWaits(params?: OriParams) {
    return QUIET.includes(params?.from);
}

/** Null for a screen a newer server knows and this build does not. */
export function openHref(
    { accountName, given, purchase, screen }: OpenScreen,
    ledger: Pick<SpokenLedger, "accounts"> | SpokenLedger
): Href | null {
    const { accounts } = ledger;
    const account = uniqueMatch(accounts, accountName, ({ name }) => name, { loose: true });
    if (screen === "account" && account !== null) {
        return { params: { accountId: account.id }, pathname: "/accounts/[accountId]" };
    }
    if (screen === "exchange" && given !== undefined) {
        const { params, pathname } = HREF.exchange;
        const { amount, currency } = given;
        // The form takes bolívares as what arrives unless it is told which account they left.
        const from = accounts.find((candidate) => candidate.currency === currency);
        return {
            params: {
                ...params,
                amount: String(amount),
                currency,
                ...(from !== undefined && { fromAccountId: from.id }),
            },
            pathname,
        };
    }
    if (screen === "newInstallments" && purchase !== undefined && "zone" in ledger) {
        return saidPurchaseHref(accountName, purchase, ledger);
    }
    return screen in HREF ? HREF[screen] : null;
}
