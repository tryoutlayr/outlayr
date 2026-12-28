import type { MoveAnswer, MoveQuestion } from "@outlayr/backend/confect/emailFiling.spec";
import { isUsdValued } from "@outlayr/money/currency";

export type BankEmailQuestion = typeof MoveQuestion.Type;
export type BankEmailAnswer = typeof MoveAnswer.Type;

interface AnswerAccount {
    readonly currency: string;
    readonly id: string;
}

/** What the user picked so far. `other` is the account across from the bank that sent the email. */
export type QuestionPick = { kind: "notMove" } | { kind: "move"; other: AnswerAccount };

export interface QuestionDraft {
    readonly amount: number;
    /** The account of the bank that sent the email. */
    readonly own: AnswerAccount | null;
    readonly pick: QuestionPick | null;
}

const fits = (account: AnswerAccount, currency: string | null) =>
    currency === null || account.currency === currency || (isUsdValued(account.currency) && isUsdValued(currency));

/** Only an entry filed as income arrived at the bank that wrote. Every other question is about money leaving. */
export const sidesOf = (question: BankEmailQuestion, incoming: boolean) =>
    incoming ? { other: question.from, own: question.to } : { other: question.to, own: question.from };

export const accountsFor = <A extends AnswerAccount>(
    accounts: readonly A[],
    currency: string | null,
    except: string | null
) => accounts.filter((account) => account.id !== except && fits(account, currency));

/** The currency of the one amount the email left out, or null when nothing has to be typed. */
export function askedCurrency(question: BankEmailQuestion, incoming: boolean, { own, pick }: QuestionDraft) {
    const sides = sidesOf(question, incoming);
    if (pick === null) {
        return null;
    }
    if (sides.own.amount === null) {
        return own?.currency ?? null;
    }
    if (pick.kind === "notMove" || sides.other.amount !== null) {
        return null;
    }
    // Dollars and a dollar stablecoin still differ by what the exchange kept.
    return pick.other.currency === sides.own.currency ? null : pick.other.currency;
}

/** Null while an account or an amount only the user knows is still missing. */
export function answerOf(question: BankEmailQuestion, incoming: boolean, draft: QuestionDraft): BankEmailAnswer | null {
    const { amount, own, pick } = draft;
    const typed = askedCurrency(question, incoming, draft) === null ? {} : { amount };
    if (pick === null || ("amount" in typed && !(amount > 0))) {
        return null;
    }
    if (pick.kind === "notMove") {
        if (question.entryId !== null) {
            return { kind: "notMove" };
        }
        return own === null ? null : { accountId: own.id, kind: "notMove", ...typed };
    }
    if (own === null) {
        return null;
    }
    const [from, to] = incoming ? [pick.other, own] : [own, pick.other];
    return { fromAccountId: from.id, kind: "move", toAccountId: to.id, ...typed };
}
