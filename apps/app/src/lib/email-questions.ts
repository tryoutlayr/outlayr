import type { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";

import type { transferAccounts } from "@/lib/transfer-create";

export type MoveQuestion = FunctionReturnType<typeof api.emailFiling.moveQuestions>[number];
export type EmailSource = FunctionReturnType<typeof api.emailFiling.sources>[number];

/** "payment" is money to, or from, someone else. Anything else is the user's own account on the other side. */
export type MoveChoice = { accountId: string; kind: "account" } | { kind: "payment" };

export const sidesOf = (question: MoveQuestion) =>
    question.incoming ? { other: question.from, own: question.to } : { other: question.to, own: question.from };

type Account = ReturnType<typeof transferAccounts>[number];

export function choicesOf(question: MoveQuestion, ownId: string | null, accounts: readonly Account[]) {
    const { other } = sidesOf(question);
    return accounts.filter(
        ({ currency, localId }) => localId !== ownId && (other.currency === null || currency === other.currency)
    );
}

/** The figure no email said, in its account's currency. Null when nothing is missing. It is asked, never worked out. */
export function missingAmount(
    question: MoveQuestion,
    choice: MoveChoice,
    currencyOf: (accountId: string | null) => string | null,
    ownId: string | null
): { accountId: string | null; currency: string } | null {
    const { other, own } = sidesOf(question);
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

type MoveReply = FunctionArgs<typeof api.emailFiling.answerMove>["answer"];

/** What to send, or null while something is missing. An unfinished figure is missing, never the last one read. */
export function replyOf({
    amount,
    choice,
    missing,
    ownId,
    question,
    unfinished,
}: {
    amount: number | null;
    choice: MoveChoice | null;
    missing: ReturnType<typeof missingAmount>;
    ownId: string | null;
    question: MoveQuestion;
    unfinished: boolean;
}): MoveReply | null {
    if (choice === null || (missing !== null && (unfinished || amount === null || amount <= 0))) {
        return null;
    }
    const figure = missing === null || amount === null ? {} : { amount };
    if (choice.kind === "payment") {
        return ownId === null && question.entryId === null
            ? null
            : { ...figure, ...(ownId !== null && { accountId: ownId }), kind: "notMove" };
    }
    if (ownId === null) {
        return null;
    }
    const [fromAccountId, toAccountId] = question.incoming ? [choice.accountId, ownId] : [ownId, choice.accountId];
    return { ...figure, fromAccountId, kind: "move", toAccountId };
}
