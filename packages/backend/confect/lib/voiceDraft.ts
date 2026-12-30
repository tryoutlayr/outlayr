import { EVERY_ORDER } from "@outlayr/money/installment-draft";
import * as Schema from "effect/Schema";

import { ReceiptDraft } from "../receiptScan.spec";
import { QuestionPeriod, VoiceQuestion } from "./voiceQuestion";

export const MAX_DICTATION_PREVIEWS = 8;
export const MAX_STEPS = 20;

export const RecurrenceUnit = Schema.Literals(["day", "week", "month", "year"]);

export type RecurrenceUnit = typeof RecurrenceUnit.Type;

export const VoiceRecurrence = Schema.Struct({ every: Schema.Number, unit: RecurrenceUnit });

export type VoiceRecurrence = typeof VoiceRecurrence.Type;

const draftBase = {
    amount: Schema.Number,
    currency: Schema.NullOr(Schema.String),
    date: Schema.String,
    details: Schema.NullOr(Schema.String),
};

export const VoiceEntryDraft = Schema.Struct({
    ...draftBase,
    accountName: Schema.NullOr(Schema.String),
    categoryName: Schema.NullOr(Schema.String),
    domain: Schema.NullOr(Schema.String),
    income: Schema.Boolean,
    kind: Schema.Literal("entry"),
    merchant: Schema.String,
    parentCategoryName: Schema.optional(Schema.NullOr(Schema.String)),
    recurrence: Schema.NullOr(VoiceRecurrence),
});

export type VoiceEntryDraft = typeof VoiceEntryDraft.Type;

export const VoiceTransferDraft = Schema.Struct({
    ...draftBase,
    fromAccountName: Schema.NullOr(Schema.String),
    kind: Schema.Literal("transfer"),
    toAccountName: Schema.NullOr(Schema.String),
});

export type VoiceTransferDraft = typeof VoiceTransferDraft.Type;

export const VoiceDraft = Schema.Union([VoiceEntryDraft, VoiceTransferDraft]);

export type VoiceDraft = typeof VoiceDraft.Type;

export const QUOTE_FIELDS = ["amount", "merchant", "category", "account", "date", "schedule"] as const;

export const VoiceQuote = Schema.Struct({ field: Schema.Literals(QUOTE_FIELDS), text: Schema.String });

export type VoiceQuote = typeof VoiceQuote.Type;

export const DRAFT_FIELDS = [
    "accountName",
    "amount",
    "categoryName",
    "currency",
    "date",
    "details",
    "kind",
    "merchant",
    "recurrence",
    "toAccountName",
] as const;

export type DraftField = (typeof DRAFT_FIELDS)[number];

export const ENTRY_KINDS = ["entry", "expense", "income", "transfer"] as const;

export const ENTRY_PICKS = ["all", "last", "one"] as const;

/** Which saved entries are meant. The phone looks for them: the server never sees the ledger. */
export const EntryFind = Schema.Struct({
    accountName: Schema.NullOr(Schema.String),
    amount: Schema.NullOr(Schema.Number),
    categoryName: Schema.NullOr(Schema.String),
    kind: Schema.Literals(ENTRY_KINDS),
    matching: Schema.NullOr(Schema.String),
    period: Schema.NullOr(QuestionPeriod),
    /** "one" that fits several is a question for the person, never a guess. */
    pick: Schema.Literals(ENTRY_PICKS),
});

export type EntryFind = typeof EntryFind.Type;

/** Null leaves a value as it is. */
export const EntryChange = Schema.Struct({
    accountName: Schema.NullOr(Schema.String),
    amount: Schema.NullOr(Schema.Number),
    categoryName: Schema.NullOr(Schema.String),
    currency: Schema.NullOr(Schema.String),
    date: Schema.NullOr(Schema.String),
    details: Schema.NullOr(Schema.String),
    merchant: Schema.NullOr(Schema.String),
});

export type EntryChange = typeof EntryChange.Type;

export const DEBT_VERBS = ["borrowed", "gotPaidBack", "lent", "paidBack"] as const;

export type DebtVerb = (typeof DEBT_VERBS)[number];

/** What a step can be about besides an entry. */
export const MONEY_KINDS = ["budget", "goal", "payday", "payment", ...DEBT_VERBS] as const;

/** What a step can be about in the app itself. */
export const SETUP_KINDS = [
    "account",
    "category",
    "creditAccount",
    "guide",
    "incomeCategory",
    "screen",
    "setting",
] as const;

const NullableText = Schema.NullOr(Schema.String);

/** Sets the limit of a category, or of everything, over the one there is. */
export const BudgetStep = Schema.Struct({
    /** Null takes the budget away. */
    amount: Schema.NullOr(Schema.Number),
    categoryName: NullableText,
    currency: NullableText,
    do: Schema.Literal("budget"),
    /** Null keeps the period it has, or a month for a new one. */
    unit: Schema.NullOr(RecurrenceUnit),
});

export type BudgetStep = typeof BudgetStep.Type;

export const GoalStep = Schema.Struct({
    accountName: NullableText,
    amount: Schema.NullOr(Schema.Number),
    currency: NullableText,
    date: NullableText,
    do: Schema.Literal("goal"),
    how: Schema.Literals(["add", "delete", "edit"]),
    /** Which saved goal is meant. */
    matching: NullableText,
    name: NullableText,
});

export type GoalStep = typeof GoalStep.Type;

export const DebtStep = Schema.Struct({
    accountName: NullableText,
    amount: Schema.Number,
    /** Only for something bought or sold on credit, which moves no money yet. */
    categoryName: NullableText,
    currency: NullableText,
    date: Schema.String,
    details: NullableText,
    do: Schema.Literal("debt"),
    person: Schema.String,
    verb: Schema.Literals(DEBT_VERBS),
});

export type DebtStep = typeof DebtStep.Type;

/** Pays a loan, or an installment of a purchase. The phone knows which of the two the name is. */
export const PaymentStep = Schema.Struct({
    accountName: NullableText,
    /** Null is what is due. */
    amount: Schema.NullOr(Schema.Number),
    currency: NullableText,
    date: Schema.String,
    do: Schema.Literal("payment"),
    matching: NullableText,
});

export type PaymentStep = typeof PaymentStep.Type;

export const PayPattern = Schema.Union([
    Schema.Struct({ day: Schema.Number, kind: Schema.Literal("monthly") }),
    Schema.Struct({ first: Schema.Number, kind: Schema.Literal("twice"), second: Schema.Number }),
    /** Sunday is 0. */
    Schema.Struct({ kind: Schema.Literals(["fortnightly", "weekly"]), weekday: Schema.Number }),
]);

export type PayPattern = typeof PayPattern.Type;

export const PaydayStep = Schema.Struct({
    accountName: NullableText,
    amount: Schema.Number,
    currency: NullableText,
    /** The next one, when it was said. */
    date: NullableText,
    do: Schema.Literal("payday"),
    name: NullableText,
    pattern: Schema.NullOr(PayPattern),
});

export type PaydayStep = typeof PaydayStep.Type;

export const MoneyStep = Schema.Union([BudgetStep, DebtStep, GoalStep, PaydayStep, PaymentStep]);

export type MoneyStep = typeof MoneyStep.Type;

export const AccountBrand = Schema.Struct({ domain: Schema.String, name: Schema.String });

export const AccountStep = Schema.Struct({
    /** What a new one holds, or owes when it is credit. */
    amount: Schema.NullOr(Schema.Number),
    /** The company a new one is with, for its logo. The model's guess, so the app decides what it is sure of. */
    brand: Schema.optional(AccountBrand),
    /** The company when its website is not known. Never a plain name: the app may look it up on the web. */
    company: Schema.optional(Schema.String),
    currency: NullableText,
    do: Schema.Literal("account"),
    how: Schema.Literals(["add", "archive", "rename"]),
    /** Money owed, like a credit card. Only told apart for a new one. */
    isCredit: Schema.Boolean,
    /** Its name now. Null for a new one. */
    matching: NullableText,
    /** Null when it is only put away. */
    name: NullableText,
});

export type AccountStep = typeof AccountStep.Type;

export const CategoryStep = Schema.Struct({
    do: Schema.Literal("category"),
    how: Schema.Literals(["add", "rename"]),
    income: Schema.Boolean,
    matching: NullableText,
    name: Schema.String,
    /** The one a new one goes inside. */
    parentName: NullableText,
});

export type CategoryStep = typeof CategoryStep.Type;

export const ORI_SETTINGS = ["budgetAlerts", "currency", "hideAmounts", "reminders", "theme"] as const;

export const SettingStep = Schema.Struct({
    do: Schema.Literal("setting"),
    setting: Schema.Literals(ORI_SETTINGS),
    /** "on" or "off", a currency code, or "light", "dark" or "system". */
    value: Schema.String,
});

export type SettingStep = typeof SettingStep.Type;

export const SetupStep = Schema.Union([AccountStep, CategoryStep, SettingStep]);

export type SetupStep = typeof SetupStep.Type;

export const ORI_SCREENS = [
    "account",
    "accounts",
    "banks",
    "budgets",
    "calculator",
    "categories",
    "debts",
    "deleted",
    "erase",
    "exchange",
    "export",
    "goals",
    "import",
    "insights",
    "installments",
    "invite",
    "newInstallments",
    "notifications",
    "plan",
    "profile",
    "recap",
    "restore",
    "search",
    "settings",
    "sync",
    "upcoming",
] as const;

/** A purchase in installments, only as far as it was said. Null leaves what the app starts with. */
export const SaidPurchase = Schema.Struct({
    /** The whole price, never what one installment is. */
    amount: Schema.NullOr(Schema.Finite),
    categoryName: NullableText,
    count: Schema.NullOr(Schema.Int),
    /** What every amount here is in. Null when none was said: it is then the account's own. */
    currency: NullableText,
    date: NullableText,
    /** What one installment is. */
    each: Schema.NullOr(Schema.Finite),
    every: Schema.NullOr(Schema.Literals(EVERY_ORDER)),
    name: NullableText,
    upfront: Schema.NullOr(
        Schema.Union([Schema.Struct({ amount: Schema.Finite }), Schema.Struct({ share: Schema.Finite })])
    ),
});

export type SaidPurchase = typeof SaidPurchase.Type;

/** A part of the app to show. Older apps say what the `unsupported` miss that comes along says. */
export const OpenScreen = Schema.Struct({
    accountName: NullableText,
    /** What they gave in an exchange, when said. */
    given: Schema.optional(Schema.Struct({ amount: Schema.Finite, currency: Schema.String })),
    /** Comes with `newInstallments`. An app that does not know it opens the sheet empty. */
    purchase: Schema.optional(SaidPurchase),
    screen: Schema.Literals(ORI_SCREENS),
});

export type OpenScreen = typeof OpenScreen.Type;

/** What the app has written steps for. */
export const GUIDE_TOPICS = [
    "account",
    "autolog",
    "bank",
    "budget",
    "category",
    "creditCard",
    "currency",
    "debt",
    "deleteEntry",
    "editEntry",
    "exchange",
    "expense",
    "export",
    "goal",
    "hideAmounts",
    "import",
    "income",
    "installments",
    "loan",
    "owe",
    "payday",
    "plan",
    "receipt",
    "recurring",
    "reminders",
    "sync",
    "theme",
    "transfer",
    "undelete",
    "widgets",
] as const;

/** How to do something in the app. Only named here: the phone has the steps, in the words its own buttons use. */
export const Guide = Schema.Struct({
    /** The closest part of the app when no topic fits. */
    screen: Schema.NullOr(Schema.Literals(ORI_SCREENS)),
    topic: Schema.NullOr(Schema.Literals(GUIDE_TOPICS)),
});

export type Guide = typeof Guide.Type;

export const PlanStep = Schema.Union([
    Schema.Struct({ do: Schema.Literal("add"), draft: VoiceDraft }),
    Schema.Struct({ do: Schema.Literal("edit"), find: EntryFind, set: EntryChange }),
    Schema.Struct({ do: Schema.Literal("delete"), find: EntryFind }),
    ...MoneyStep.members,
    ...SetupStep.members,
]);

export type PlanStep = typeof PlanStep.Type;

export const DraftMiss = Schema.Literals([
    "offTopic",
    "unsupported",
    "amount",
    /** An image that shows no purchase or payment. */
    "noPurchase",
    /** An image of one whose amount cannot be read. */
    "unreadable",
]);

export type DraftMiss = typeof DraftMiss.Type;

export const ProposedDraft = Schema.Struct({
    /** Only on a correction: what the sentence set, even to the value it already had. Empty when it changed a plan. */
    changed: Schema.optional(Schema.Array(Schema.Literals(DRAFT_FIELDS))),
    draft: Schema.Union([VoiceEntryDraft, VoiceTransferDraft, Schema.Null]),
    /** Comes with the `unsupported` miss too, for an app that has no guides. */
    guide: Schema.optional(Guide),
    /** The image belongs to another screen, which reads it under the same capture. */
    handoff: Schema.optional(Schema.Literal("installments")),
    miss: Schema.optional(DraftMiss),
    open: Schema.optional(OpenScreen),
    /** Several changes, or any to what is already saved. Comes with the `unsupported` miss, like `question`. */
    plan: Schema.optional(Schema.Array(PlanStep)),
    /** Comes with the `unsupported` miss, which is what an app that cannot answer questions shows. */
    question: Schema.optional(VoiceQuestion),
    quotes: Schema.optional(Schema.Array(VoiceQuote)),
    receipt: Schema.optional(ReceiptDraft),
});

export type ProposedDraft = typeof ProposedDraft.Type;
