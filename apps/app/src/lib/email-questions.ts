import type { api } from "@outlayr/backend/convex/_generated/api";
import { isoDay } from "@outlayr/money/ledger-zone";
import type { FunctionReturnType } from "convex/server";

import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow } from "@/lib/dashboard-series-ledger";
import type { transferAccounts } from "@/lib/transfer-create";

export type MoveQuestion = FunctionReturnType<typeof api.emailFiling.moveQuestions>[number];
export type EmailSource = FunctionReturnType<typeof api.emailFiling.sources>[number];

/** "payment" is money to, or from, someone else. Anything else is the user's own account on the other side. */
export type MoveChoice = { accountId: string; kind: "account" } | { kind: "payment" };

/** The entry a question is about is money in when the email said it arrived. Without one, money always left. */
export const isIncoming = (question: MoveQuestion, ledger: Pick<Ledger, "rows">) =>
    question.entryId !== null && ledger.rows.some(({ id, income }) => id === question.entryId && income);

export const sidesOf = (question: MoveQuestion, incoming: boolean) =>
    incoming ? { other: question.from, own: question.to } : { other: question.to, own: question.from };

type Account = ReturnType<typeof transferAccounts>[number];

export function choicesOf(
    question: MoveQuestion,
    incoming: boolean,
    ownId: string | null,
    accounts: readonly Account[]
) {
    const { other } = sidesOf(question, incoming);
    return accounts.filter(
        ({ currency, localId }) => localId !== ownId && (other.currency === null || currency === other.currency)
    );
}

/** The figure no email said, in its account's currency. Null when nothing is missing. It is asked, never worked out. */
export function missingAmount(
    question: MoveQuestion,
    incoming: boolean,
    choice: MoveChoice,
    currencyOf: (accountId: string | null) => string | null,
    ownId: string | null
): { accountId: string | null; currency: string } | null {
    const { other, own } = sidesOf(question, incoming);
    const asked = (accountId: string | null) => {
        const currency = currencyOf(accountId);
        return currency === null ? null : { accountId, currency };
    };
    if (own.amount === null) {
        return asked(ownId);
    }
    if (choice.kind === "payment" || other.amount !== null) {
        return null;
    }
    return currencyOf(choice.accountId) === own.currency ? null : asked(choice.accountId);
}

/** A question about money that is not in the ledger yet, drawn as a row so the review queue can stop on it. */
export function heldRow(question: MoveQuestion, note: string, ledger: Pick<Ledger, "currency" | "offsetAt">) {
    const known = question.from.amount === null ? question.to : question.from;
    return {
        accountId: question.from.accountId,
        amount: 0,
        at: question.date,
        categoryId: null,
        currency: known.currency ?? ledger.currency,
        day: isoDay(question.date, ledger.offsetAt(question.date)),
        feeFor: null,
        fees: [],
        id: question.id,
        income: false,
        installment: null,
        key: question.id,
        note,
        original: known.amount ?? 0,
        parentId: null,
        topId: UNCATEGORIZED_ID,
        unvalued: true,
    } satisfies LedgerRow & { fees: readonly LedgerRow[] };
}

/** Questions with no entry to open. One about an entry that has not synced yet also counts. */
export const heldQuestions = (questions: readonly MoveQuestion[], ledger: Pick<Ledger, "books">) => {
    const live = new Set(
        ledger.books.transactions.flatMap(({ deletedAt, localId }) => (deletedAt === null ? [localId] : []))
    );
    return questions.filter(({ entryId }) => entryId === null || !live.has(entryId));
};
