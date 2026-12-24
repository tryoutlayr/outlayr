import * as Schema from "effect/Schema";

import { ReceiptDraft } from "../receiptScan.spec";
import { VoiceQuestion } from "./voiceQuestion";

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
    /** Only on a correction: what the sentence set, even to the value it already had. A new entry leaves it out. */
    changed: Schema.optional(Schema.Array(Schema.Literals(DRAFT_FIELDS))),
    draft: Schema.Union([VoiceEntryDraft, VoiceTransferDraft, Schema.Null]),
    /** The image belongs to another screen, which reads it under the same capture. */
    handoff: Schema.optional(Schema.Literal("installments")),
    miss: Schema.optional(DraftMiss),
    /** Comes with the `unsupported` miss, which is what an app that cannot answer questions shows. */
    question: Schema.optional(VoiceQuestion),
    quotes: Schema.optional(Schema.Array(VoiceQuote)),
    receipt: Schema.optional(ReceiptDraft),
});

export type ProposedDraft = typeof ProposedDraft.Type;
