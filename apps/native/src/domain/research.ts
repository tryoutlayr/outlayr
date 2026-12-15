import * as Schema from "effect/Schema";

export const RESEARCH_CHOICES = {
    entry: [
        { choice: "Finding where to start", label: "research.entry.option.start" },
        { choice: "Entering the amount", label: "research.entry.option.amount" },
        { choice: "Choosing an account", label: "research.entry.option.account" },
        { choice: "Picking a category", label: "research.entry.option.category" },
        { choice: "Knowing which fields were required", label: "research.entry.option.required" },
        { choice: "Something else", label: "research.entry.option.somethingElse" },
        { choice: "Nothing was hard", label: "research.entry.option.nothingHard" },
    ],
    automatic: [
        { choice: "Reviewing entries before they’re saved", label: "research.automatic.option.review" },
        { choice: "Seeing where each entry came from", label: "research.automatic.option.source" },
        { choice: "Preventing duplicates", label: "research.automatic.option.duplicates" },
        { choice: "Undoing mistakes", label: "research.automatic.option.undo" },
        { choice: "Knowing what stays private", label: "research.automatic.option.prePrivacy" },
        { choice: "I already trust it", label: "research.automatic.option.alreadyTrust" },
        { choice: "I prefer to log entries myself", label: "research.automatic.option.preferManual" },
    ],
} as const;

export const SURVEYS = {
    entry: {
        id: "01a276d2-d637-0000-fb79-b185ee18774e",
        flag: "survey-targeting-ea550df2b9-custom",
        question: "What was hardest about adding your first entry?",
        questionId: "26888119-f36e-4c31-9761-e89247779b8c",
    },
    automatic: {
        id: "01a276d2-f996-0000-7bae-61e701bbd352",
        flag: "survey-targeting-771d55bc92-custom",
        question: "What would help you trust automatic logging most?",
        questionId: "8b948636-cce0-4c9f-8f33-9d198f4c97ae",
    },
} as const;

export type ResearchSurvey = keyof typeof SURVEYS;
export const EXPERIMENT = "first-independent-entry";
export const DAY_MS = 86_400_000;
export const QUIET_MS = 7 * DAY_MS;

const Survey = Schema.Struct({
    conditions: Schema.Record(Schema.String, Schema.Unknown),
    current_iteration: Schema.NullOr(Schema.Number),
    end_date: Schema.Null,
    feature_flag_keys: Schema.optional(Schema.Array(Schema.Unknown)),
    id: Schema.String,
    internal_targeting_flag_key: Schema.String,
    linked_flag_key: Schema.optional(Schema.Null),
    questions: Schema.Tuple([
        Schema.Struct({
            choices: Schema.Array(Schema.String),
            hasOpenChoice: Schema.Literal(false),
            id: Schema.String,
            question: Schema.String,
            type: Schema.Literal("single_choice"),
        }),
    ]),
    schedule: Schema.Literal("once"),
    start_date: Schema.String,
    targeting_flag_key: Schema.optional(Schema.Null),
    type: Schema.Literal("api"),
});

export const isSurvey = Schema.is(Survey);

// A changed order would silently map a localized answer to the wrong choice.
export function matchesSurvey(kind: ResearchSurvey, value: typeof Survey.Type, now: number): boolean {
    const expected = SURVEYS[kind];
    const choices = RESEARCH_CHOICES[kind];
    const [question] = value.questions;
    return (
        value.id === expected.id &&
        Date.parse(value.start_date) <= now &&
        !value.current_iteration &&
        value.internal_targeting_flag_key === expected.flag &&
        !value.feature_flag_keys?.length &&
        Object.keys(value.conditions).length === 1 &&
        value.conditions.seenSurveyWaitPeriodInDays === 7 &&
        question.id === expected.questionId &&
        question.question === expected.question &&
        question.choices.length === choices.length &&
        choices.every(({ choice }, index) => choice === question.choices[index])
    );
}

export function surveyDue(trigger: number, now: number): boolean {
    return trigger > 0 && now - trigger >= DAY_MS && now - trigger < 30 * DAY_MS;
}
