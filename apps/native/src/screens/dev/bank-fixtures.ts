import type { Id } from "@outlayr/backend/convex/_generated/dataModel";
import * as Schema from "effect/Schema";

import type { BankInstitution, LinkedBankAccount } from "@/domain/linked-banks";

const DAY_MS = 86_400_000;

interface Balance {
    asOf: number;
    currency: string;
    currentMinor: number;
}

const balance = (currentMinor: number, now: number): Balance => ({ asOf: now - 60_000, currency: "USD", currentMinor });

function account(
    name: string,
    now: number,
    rest: Partial<LinkedBankAccount> & Pick<LinkedBankAccount, "last4">
): LinkedBankAccount {
    return {
        balance: null,
        balances: true,
        filedSeq: null,
        filesInto: null,
        // SAFETY: fixture rows never reach the server under this id.
        id: `fixture-${name}` as Id<"bankAccounts">,
        institution: "Chase",
        kind: "cash",
        linkedAt: now - 19 * DAY_MS,
        name,
        pendingIds: [],
        provider: "stripe",
        pulledAt: now - 60_000,
        status: "active",
        transactionsAsOf: null,
        transferLegs: [],
        transferLegsComplete: true,
        ...rest,
    };
}

const BANK_STATES = ["ended", "relink", "two", "working"] as const;
export type BankState = (typeof BANK_STATES)[number];
export const isBankState = Schema.is(Schema.Literals(BANK_STATES));

export function bankAccounts(state: BankState, now: number): readonly [LinkedBankAccount, ...LinkedBankAccount[]] {
    const checking = account("Checking", now, { balance: balance(120_480, now), last4: "0421" });
    const card = account("Sapphire", now, { balance: balance(-31_022, now), kind: "credit", last4: "3284" });
    switch (state) {
        case "ended": {
            return [
                { ...checking, balance: null, status: "disconnected" },
                { ...card, balance: null, status: "disconnected" },
            ];
        }
        case "relink": {
            return [{ ...checking, pulledAt: now - 3 * DAY_MS, status: "relink" }, card];
        }
        case "two": {
            return [
                checking,
                card,
                account("Spending", now, { institution: "Ally", last4: "7710", linkedAt: now, pulledAt: null }),
            ];
        }
        default: {
            return [checking, card];
        }
    }
}

export const INSTITUTIONS: readonly BankInstitution[] = [
    ...["Chase", "Bank of America", "Wells Fargo", "Capital One", "Citi"].map((name) => ({
        catchAll: false,
        country: "US",
        name,
    })),
    { catchAll: true, country: "US", name: "US banks" },
    { catchAll: true, country: "CA", name: "Canadian banks" },
].map((row) => ({
    ...row,
    // SAFETY: fixture rows never reach the server under this id.
    id: `fixture-${row.name}` as Id<"bankInstitutions">,
    logo: null,
    provider: "stripe",
}));
