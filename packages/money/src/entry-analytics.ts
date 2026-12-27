import { flow } from "effect/Function";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const WebTransactionSaved = Schema.Struct({
    mode: Schema.Literal("create"),
    source: Schema.Literals(["form", "onboarding", "voice"]),
    transaction_type: Schema.Literals(["expense", "income"]),
});

export type WebTransactionSaved = typeof WebTransactionSaved.Type;

const TransactionSaved = Schema.Struct({
    has_people: Schema.optionalKey(Schema.Boolean),
    has_split: Schema.optionalKey(Schema.Boolean),
    is_subscription: Schema.optionalKey(Schema.Boolean),
    mode: Schema.Literals(["create", "edit"]),
    source: Schema.Literals([
        ...WebTransactionSaved.fields.source.literals,
        "notification",
        "scan",
        "shortcut",
        "suggestion",
        "wallet",
        "watch",
    ]),
    transaction_type: WebTransactionSaved.fields.transaction_type,
});

export type TransactionSaved = typeof TransactionSaved.Type;

const InstallmentPlanSaved = Schema.Struct({
    mode: Schema.Literals(["create", "edit"]),
    /** `entry` is the expense editor, where a plan is added to an expense or follows its new price. */
    source: Schema.Literals(["entry", "form", "scan"]),
});

export type InstallmentPlanSaved = typeof InstallmentPlanSaved.Type;

// A structurally compatible object can still carry ledger fields. Only send the decoded copy.
export const transactionSavedProperties = flow(Schema.decodeOption(TransactionSaved), Option.getOrNull);
export const webTransactionSavedProperties = flow(Schema.decodeOption(WebTransactionSaved), Option.getOrNull);
export const installmentPlanSavedProperties = flow(Schema.decodeOption(InstallmentPlanSaved), Option.getOrNull);
