import * as Schema from "effect/Schema";

import { compareVersions } from "./syncOrder";
import type { Version } from "./syncOrder";

// Mirrors `WireValue` in apps/native/src/data/sync-engine-core.ts: instants arrive as epoch ms, never a `Date`.
export type WireValue = boolean | number | string | null;

export type WireFields = Record<string, WireValue>;

// Replicated tables follow docs/internals/convex-sync.md: foreign keys hold `localId`s, never Convex Ids.
// Shared by tables/ and sync.ts so they cannot drift: a column in only one would replicate as silently missing data.
/**
 * Only on what the server took in after an erase, and never sent: which erase that was, and when the row was written,
 * by the server's clock. `updatedAt` can't say, since it also rises to win a conflict.
 */
export const erasureStamps = {
    sinceErase: Schema.optional(Schema.Number),
    writtenAt: Schema.optional(Schema.Number),
};

/**
 * Never sent: the members a delete of this row was refused for. `eras` beat the tombstones their phones may still hold,
 * the newest last, and `seq` is where the row was handed back.
 */
const handedBack = Schema.Array(
    Schema.Struct({ eras: Schema.Array(Schema.Number), memberId: Schema.String, seq: Schema.Number })
);

export type HandedBack = typeof handedBack.Type;

export const replicated = {
    /** Soft-delete tombstone; rows are never removed. */
    deletedAt: Schema.NullOr(Schema.Number),
    deviceId: Schema.String,
    handedBack: Schema.optional(handedBack),
    localId: Schema.String,
    restoredAt: Schema.optional(Schema.NullOr(Schema.Number)),
    seq: Schema.Number,
    /** Client wall clock at the edit. */
    updatedAt: Schema.Number,
    userId: Schema.String,
    ...erasureStamps,
};

export const categoryFields = {
    color: Schema.NullOr(Schema.String),
    customName: Schema.optional(Schema.Boolean),
    dateCreated: Schema.NullOr(Schema.Number),
    emoji: Schema.NullOr(Schema.String),
    icon: Schema.NullOr(Schema.String),
    income: Schema.Boolean,
    name: Schema.NullOr(Schema.String),
    parentId: Schema.NullOr(Schema.String),
    preset: Schema.optional(Schema.NullOr(Schema.String)),
    sortOrder: Schema.Number,
};

export const transactionFields = {
    accountId: Schema.NullOr(Schema.String),
    amount: Schema.Number,
    amountUsd: Schema.NullOr(Schema.Number),
    categoryId: Schema.NullOr(Schema.String),
    /** Server-stamped from the pushing account, never the client's value; optional so older builds still validate. */
    createdBy: Schema.optional(Schema.NullOr(Schema.String)),
    currency: Schema.NullOr(Schema.String),
    customColor: Schema.NullOr(Schema.String),
    date: Schema.Number,
    day: Schema.Number,
    details: Schema.NullOr(Schema.String),
    emoji: Schema.NullOr(Schema.String),
    exchangeRate: Schema.NullOr(Schema.Number),
    exchangeRateType: Schema.NullOr(Schema.String),
    feeForId: Schema.optional(Schema.NullOr(Schema.String)),
    feeRate: Schema.optional(Schema.NullOr(Schema.Number)),
    icon: Schema.NullOr(Schema.String),
    imageColor: Schema.NullOr(Schema.String),
    /** A key, not a url: `r2.getUrl` signs for 15 minutes, so every read re-mints from the key. */
    imageKey: Schema.NullOr(Schema.String),
    income: Schema.Boolean,
    installmentId: Schema.optional(Schema.NullOr(Schema.String)),
    month: Schema.Number,
    note: Schema.String,
    occurrencePeriod: Schema.optional(Schema.NullOr(Schema.String)),
    onceRecurring: Schema.Boolean,
    paidVia: Schema.optional(Schema.NullOr(Schema.String)),
    receipt: Schema.optional(Schema.NullOr(Schema.String)),
    /** Optional, not just nullable: an older build omits the key, and a required field rejects the whole batch. */
    recurringAnchorDay: Schema.optional(Schema.NullOr(Schema.Number)),
    recurringCoefficient: Schema.Number,
    recurringEndDate: Schema.NullOr(Schema.Number),
    recurringType: Schema.Number,
    transferId: Schema.optional(Schema.NullOr(Schema.String)),
    uncleared: Schema.optional(Schema.Boolean),
    unreviewed: Schema.optional(Schema.Boolean),
};

export const transferFields = {
    /** Server-stamped from the pushing account, never the client's value; optional so older builds still validate. */
    createdBy: Schema.optional(Schema.NullOr(Schema.String)),
    date: Schema.Number,
    dateCreated: Schema.Number,
    day: Schema.Number,
    exchangeRate: Schema.NullOr(Schema.Number),
    exchangeRateType: Schema.NullOr(Schema.String),
    fromAccountId: Schema.String,
    fromAmount: Schema.Number,
    fromAmountUsd: Schema.NullOr(Schema.Number),
    fromCurrency: Schema.String,
    /** Optional for older builds; `push` patches, so an absent key leaves the stored link alone. */
    installmentPlanId: Schema.optional(Schema.NullOr(Schema.String)),
    month: Schema.Number,
    note: Schema.String,
    /** Optional for older builds; `push` patches, so an absent key leaves the stored split alone. */
    splitForId: Schema.optional(Schema.NullOr(Schema.String)),
    toAccountId: Schema.String,
    toAmount: Schema.Number,
    toAmountUsd: Schema.NullOr(Schema.Number),
    toCurrency: Schema.String,
};

export const accountFields = {
    /** Optional for older builds; `push` patches, so an absent key leaves a stored archive alone. */
    archivedAt: Schema.optional(Schema.NullOr(Schema.Number)),
    /** Optional for older builds; `push` patches, so an absent key leaves a stored check alone. */
    checkedAt: Schema.optional(Schema.NullOr(Schema.Number)),
    creditLimit: Schema.optional(Schema.NullOr(Schema.Number)),
    currency: Schema.String,
    customColor: Schema.NullOr(Schema.String),
    dateCreated: Schema.Number,
    emoji: Schema.NullOr(Schema.String),
    icon: Schema.NullOr(Schema.String),
    imageColor: Schema.NullOr(Schema.String),
    imageKey: Schema.NullOr(Schema.String),
    initialBalance: Schema.Number,
    initialBalanceDate: Schema.Number,
    initialBalanceUsd: Schema.NullOr(Schema.Number),
    /** Annual fraction (0.18 = 18%). Optional so older builds still validate. */
    interestRate: Schema.optional(Schema.NullOr(Schema.Number)),
    /** Optional for older builds; absent reads as `asset` (`@outlayr/money/account-kind`). */
    kind: Schema.optional(Schema.NullOr(Schema.String)),
    loanAutopay: Schema.optional(Schema.NullOr(Schema.Boolean)),
    loanFirstDue: Schema.optional(Schema.NullOr(Schema.Number)),
    loanFromAccountId: Schema.optional(Schema.NullOr(Schema.String)),
    loanLender: Schema.optional(Schema.NullOr(Schema.String)),
    loanPayment: Schema.optional(Schema.NullOr(Schema.Number)),
    loanPrincipal: Schema.optional(Schema.NullOr(Schema.Number)),
    loanTermMonths: Schema.optional(Schema.NullOr(Schema.Number)),
    /** Epoch ms when an asset's fixed yield pays out. Optional so older builds still validate. */
    maturityDate: Schema.optional(Schema.NullOr(Schema.Number)),
    name: Schema.String,
    paymentDay: Schema.optional(Schema.NullOr(Schema.Number)),
    sortOrder: Schema.Number,
    statementDay: Schema.optional(Schema.NullOr(Schema.Number)),
    /** "YYYY-MM-DD", when the bank moved one statement's due date. Optional so older builds still validate. */
    statementDueOn: Schema.optional(Schema.NullOr(Schema.String)),
};

// `imageUri` is a device-local path that must never replicate; it stays here only so older documents validate.
export const transactionColumns = {
    ...transactionFields,
    // Optional in storage only, for documents older than accounts; the wire keeps it required.
    accountId: Schema.optional(Schema.NullOr(Schema.String)),
    imageUri: Schema.optional(Schema.NullOr(Schema.String)),
};

export const mainBudgetFields = {
    amount: Schema.Number,
    amountUsd: Schema.NullOr(Schema.Number),
    currency: Schema.NullOr(Schema.String),
    dateCreated: Schema.NullOr(Schema.Number),
    green: Schema.Boolean,
    name: Schema.NullOr(Schema.String),
    rollover: Schema.Boolean,
    startDate: Schema.NullOr(Schema.Number),
    type: Schema.Number,
};

export const budgetFields = {
    ...mainBudgetFields,
    categoryId: Schema.NullOr(Schema.String),
};

export const savingsGoalFields = {
    accountId: Schema.String,
    currency: Schema.String,
    dateCreated: Schema.Number,
    exchangeRate: Schema.optional(Schema.NullOr(Schema.Number)),
    name: Schema.String,
    sortOrder: Schema.Number,
    /** Optional though NOT NULL locally: `pushRow` validates arguments, so an older build's row rejects the batch. */
    startAmount: Schema.optional(Schema.Number),
    startAmountUsd: Schema.optional(Schema.NullOr(Schema.Number)),
    targetAmount: Schema.Number,
    targetAmountUsd: Schema.NullOr(Schema.Number),
    /** Null is a goal with no deadline. Phones cannot store one, so their sync leaves it out. */
    targetDate: Schema.NullOr(Schema.Number),
};

export const appMetaFields = {
    value: Schema.NullOr(Schema.String),
};

export const tagFields = {
    color: Schema.NullOr(Schema.String),
    name: Schema.String,
    sortOrder: Schema.Number,
};

export const transactionTagFields = {
    tagId: Schema.String,
    transactionId: Schema.String,
};

export const transactionPhotoFields = {
    imageColor: Schema.NullOr(Schema.String),
    imageKey: Schema.NullOr(Schema.String),
    sortOrder: Schema.Number,
    transactionId: Schema.String,
};

export const transactionAttachmentFields = {
    imageKey: Schema.NullOr(Schema.String),
    name: Schema.NullOr(Schema.String),
    sortOrder: Schema.Number,
    transactionId: Schema.String,
};

export const transactionSplitFields = {
    amount: Schema.Number,
    categoryId: Schema.NullOr(Schema.String),
    sortOrder: Schema.Number,
    transactionId: Schema.String,
};

export const installmentPlanFields = {
    accountId: Schema.String,
    dateCreated: Schema.Number,
    transactionId: Schema.String,
};

/** `sequence` 0 is the upfront payment. */
export const installmentFields = {
    amount: Schema.Number,
    dueDate: Schema.Number,
    planId: Schema.String,
    sequence: Schema.Number,
};

/** `amount` is in the order's account currency. */
export const outsidePaymentFields = {
    amount: Schema.Number,
    amountUsd: Schema.NullOr(Schema.Number),
    date: Schema.Number,
    planId: Schema.String,
};

/** `amount` is in the plan's account currency. Applying an existing transfer moves no money. */
export const installmentAllocationFields = {
    amount: Schema.Number,
    dateCreated: Schema.Number,
    planId: Schema.String,
    transferId: Schema.String,
};

export const budgetPlanFields = {
    amount: Schema.NullOr(Schema.Number),
    categoryId: Schema.String,
    currency: Schema.NullOr(Schema.String),
    month: Schema.Number,
};

export const profileFields = {
    customColor: Schema.NullOr(Schema.String),
    dateCreated: Schema.Number,
    emoji: Schema.NullOr(Schema.String),
    icon: Schema.NullOr(Schema.String),
    imageColor: Schema.NullOr(Schema.String),
    imageKey: Schema.NullOr(Schema.String),
    name: Schema.String,
    sortOrder: Schema.Number,
};

// Kept on an invite and a membership too, for when the owner's registry row has not reached the server yet.
export const SharedProfileLook = Schema.Struct({
    customColor: profileFields.customColor,
    emoji: profileFields.emoji,
    icon: profileFields.icon,
    imageColor: profileFields.imageColor,
    imageKey: profileFields.imageKey,
    name: profileFields.name,
});

export const outsideMoveFields = {
    accountId: Schema.String,
    adjustment: Schema.optional(Schema.Boolean),
    amount: Schema.Number,
    amountUsd: Schema.NullOr(Schema.Number),
    date: Schema.Number,
    note: Schema.String,
};

const TOMBSTONED_TABLES = [
    "categories",
    "transactions",
    "budgets",
    "mainBudget",
    "budgetPlans",
    "savingsGoals",
    "tags",
    "transactionTags",
    "transactionPhotos",
    "transactionSplits",
    "accounts",
    // After `accounts`: a transfer's two legs are account localIds.
    "transfers",
    "installmentPlans",
    "installments",
    "outsidePayments",
    "installmentAllocations",
    "outsideMoves",
    "transactionAttachments",
    "profiles",
] as const;

// Pull order. `appMeta` goes last: its identity is a key, so nothing keys off its position.
export const SYNCED_TABLES = [...TOMBSTONED_TABLES, "appMeta"] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number];

export const FIELDS_BY_TABLE = {
    accounts: accountFields,
    appMeta: appMetaFields,
    budgetPlans: budgetPlanFields,
    budgets: budgetFields,
    categories: categoryFields,
    installmentAllocations: installmentAllocationFields,
    installmentPlans: installmentPlanFields,
    installments: installmentFields,
    mainBudget: mainBudgetFields,
    outsideMoves: outsideMoveFields,
    outsidePayments: outsidePaymentFields,
    profiles: profileFields,
    savingsGoals: savingsGoalFields,
    tags: tagFields,
    transactionAttachments: transactionAttachmentFields,
    transactionPhotos: transactionPhotoFields,
    transactionSplits: transactionSplitFields,
    transactionTags: transactionTagFields,
    transactions: transactionFields,
    transfers: transferFields,
} as const;

type ImageKeyTable = {
    [Table in SyncedTable]: "imageKey" extends keyof (typeof FIELDS_BY_TABLE)[Table] ? Table : never;
}[SyncedTable];

export const IMAGE_KEY_TABLES = SYNCED_TABLES.filter(
    (table): table is ImageKeyTable => "imageKey" in FIELDS_BY_TABLE[table]
);

export type Valuation = "awaiting" | "valued";

interface Valuable {
    amountUsd: number | null;
    exchangeRate?: number | null;
    exchangeRateType?: string | null;
}

// A pending custom rate waits on the person, not on a rate lookup, so transactionPolicyTieDecision (sync.ts) owns it.
export function valuationOf(fields: Valuable): Valuation | undefined {
    if (fields.amountUsd !== null) {
        return "valued";
    }
    const pendingCustom = fields.exchangeRateType === "custom" && (fields.exchangeRate ?? null) === null;
    return pendingCustom ? undefined : "awaiting";
}

interface Versioned extends Version {
    deviceId: string;
    valuation?: Valuation;
}

// The server is the only judge of a tie: a device takes its row, or keeps an unsent one and reads the row again after
// the push (writePulledRows). A rate backfill fills `amountUsd` without moving `updatedAt`, so a valued copy beats an
// unvalued one before the device does. An identical row does not win, so a re-push is a no-op.
export function incomingWins(incoming: Versioned, existing: Versioned | null): boolean {
    if (existing === null) {
        return true;
    }
    const order = compareVersions(incoming, existing);
    if (order !== 0) {
        return order > 0;
    }
    if (incoming.valuation && existing.valuation && incoming.valuation !== existing.valuation) {
        return incoming.valuation === "valued";
    }
    return incoming.deviceId > existing.deviceId;
}
