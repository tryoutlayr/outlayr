import * as Schema from "effect/Schema";

import { clampDate, MAX_NAME_LENGTH, pickKnown, trimTo } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";

export const QUESTION_SUBJECTS = ["spent", "income", "net", "balance", "upcoming", "budget"] as const;

const PERIOD_UNITS = ["day", "week", "month", "year"] as const;

const MAX_PERIODS_BACK = 60;
const MAX_PERIODS_AHEAD = 12;
const MAX_DAYS_BACK = 100 * 366;
/** The phone walks every charge a schedule makes until the last day asked about. */
const MAX_DAYS_AHEAD = 3 * 366;

/** The phone turns a calendar period into dates: only it knows which day this person's week and month start on. */
export const QuestionPeriod = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("calendar"), offset: Schema.Number, unit: Schema.Literals(PERIOD_UNITS) }),
    /** Both days included. */
    Schema.Struct({ from: Schema.String, kind: Schema.Literal("range"), to: Schema.String }),
]);

export type QuestionPeriod = typeof QuestionPeriod.Type;

/** What was asked, never the answer: the totals come from the ledger on the phone. */
export const VoiceQuestion = Schema.Struct({
    accountName: Schema.NullOr(Schema.String),
    categoryName: Schema.NullOr(Schema.String),
    /** Words to look for in the entries, such as a merchant. */
    matching: Schema.NullOr(Schema.String),
    period: Schema.NullOr(QuestionPeriod),
    subject: Schema.Literals(QUESTION_SUBJECTS),
});

export type VoiceQuestion = typeof VoiceQuestion.Type;

/** Empty strings and "none" stand for absent: the provider caps a whole answer at 16 nullable fields. */
export const QuestionOutput = Schema.Struct({
    accountName: Schema.String,
    categoryName: Schema.String,
    from: Schema.String,
    matching: Schema.String,
    offset: Schema.Finite,
    subject: Schema.Literals(QUESTION_SUBJECTS),
    to: Schema.String,
    unit: Schema.Literals(["none", ...PERIOD_UNITS]),
});

export type QuestionOutput = typeof QuestionOutput.Type;

export function normalizePeriod(
    { from, offset, to, unit }: Pick<QuestionOutput, "from" | "offset" | "to" | "unit">,
    today: string
): QuestionPeriod | null {
    const usable = (day: string) => clampDate(day, today, MAX_DAYS_BACK, MAX_DAYS_AHEAD) === day;
    if (usable(from) && usable(to) && from <= to) {
        return { from, kind: "range", to };
    }
    if (unit === "none") {
        return null;
    }
    const whole = Math.round(offset);
    return { kind: "calendar", offset: Math.min(MAX_PERIODS_AHEAD, Math.max(-MAX_PERIODS_BACK, whole)), unit };
}

export function normalizeQuestion(output: QuestionOutput, context: LedgerContext): VoiceQuestion {
    const everyCategory = context.categoryTree.flatMap(({ children, name }) => [name, ...children]);
    const spokenCategory = trimTo(output.categoryName, MAX_NAME_LENGTH);
    const categoryName = pickKnown(spokenCategory, everyCategory);
    const matching = trimTo(output.matching, MAX_NAME_LENGTH);
    return {
        // An unknown name stays as spoken, so the phone can say it has no such account instead of totalling them all.
        accountName:
            pickKnown(output.accountName, context.accounts, { loose: true }) ??
            trimTo(output.accountName, MAX_NAME_LENGTH),
        categoryName,
        matching: matching ?? (categoryName === null ? spokenCategory : null),
        period: normalizePeriod(output, context.today),
        subject: output.subject,
    };
}

/** The shape the model answers in, so a follow-up can copy what it keeps. */
export function askedFields({ accountName, categoryName, matching, period, subject }: VoiceQuestion): QuestionOutput {
    const calendar = period?.kind === "calendar" ? period : null;
    const range = period?.kind === "range" ? period : null;
    return {
        accountName: accountName ?? "",
        categoryName: categoryName ?? "",
        from: range?.from ?? "",
        matching: matching ?? "",
        offset: calendar?.offset ?? 0,
        subject,
        to: range?.to ?? "",
        unit: calendar?.unit ?? "none",
    };
}
