import { Cursor } from "@confect/core";
import type { EveryOption } from "@outlayr/money/installment-draft";
import { EntryKind } from "@outlayr/money/ledger-view";
import * as Schema from "effect/Schema";

import { FoundMerchant } from "./mcpEntries";
import { AccountSettings, BudgetStanding } from "./mcpLedger";

const Id = Schema.String;
const Version = Schema.Number;
const Name = Schema.String;
const OptionalKind = Schema.optional(EntryKind);
const ParentId = Schema.optional(Schema.NullOr(Id));
const Period = Schema.Literals(["day", "week", "month", "year"]);
const Scope = Schema.Literals(["overall", "category"]);

export const ListCategoriesInput = { kind: OptionalKind };
const ArtworkValue = Schema.optional(Schema.NullOr(Schema.String));
const CategoryArtwork = { color: ArtworkValue, emoji: ArtworkValue, icon: ArtworkValue };

export const CreateCategoryInput = {
    ...CategoryArtwork,
    idempotencyKey: Schema.String,
    kind: EntryKind,
    name: Name,
    parentId: ParentId,
};
export const UpdateCategoryInput = {
    categoryId: Id,
    expectedVersion: Version,
    patch: Schema.Struct({ ...CategoryArtwork, name: Schema.optional(Name), parentId: ParentId }),
};
export const Category = Schema.Struct({
    color: Schema.NullOr(Schema.String),
    emoji: Schema.NullOr(Schema.String),
    icon: Schema.NullOr(Schema.String),
    id: Id,
    kind: EntryKind,
    name: Schema.NullOr(Name),
    parentId: Schema.NullOr(Id),
    version: Version,
});
export const Categories = Schema.Struct({ categories: Schema.mutable(Schema.Array(Category)) });

export const CreateBudgetInput = {
    amount: Schema.Number,
    categoryId: Schema.optional(Id),
    currency: Schema.String,
    idempotencyKey: Schema.String,
    period: Period,
    rollover: Schema.Boolean,
    scope: Scope,
    startDate: Schema.optional(Schema.String),
};
export const UpdateBudgetInput = {
    budgetId: Id,
    expectedVersion: Version,
    patch: Schema.Struct({
        amount: Schema.optional(Schema.Number),
        currency: Schema.optional(Schema.String),
        period: Schema.optional(Period),
        rollover: Schema.optional(Schema.Boolean),
        startDate: Schema.optional(Schema.String),
    }),
};
export const SavedBudget = Schema.Struct({
    ...BudgetStanding,
    categoryId: Schema.NullOr(Id),
    currency: Schema.String,
    scope: Scope,
    name: Schema.NullOr(Name),
});

const AccountKind = Schema.Literals(["asset", "liability", "person"]);
const CreatedAccountKind = Schema.Literals(["asset", "liability"]);

const AccountOptions = {
    artwork: Schema.optional(
        Schema.NullOr(
            Schema.Struct({
                ...CategoryArtwork,
                imageKey: ArtworkValue,
                website: Schema.optional(Schema.String),
            })
        )
    ),
    creditLimit: Schema.optional(AccountSettings.creditLimit),
    paymentDay: Schema.optional(AccountSettings.paymentDay),
    statementDay: Schema.optional(AccountSettings.statementDay),
};

export type AccountOptions = Schema.Struct.Type<typeof AccountOptions>;

export const CreateAccountInput = {
    ...AccountOptions,
    currency: Schema.String,
    idempotencyKey: Schema.optional(Schema.String),
    initialBalance: Schema.optional(Schema.Number),
    kind: CreatedAccountKind,
    name: Name,
};
export const UpdateAccountInput = {
    ...AccountOptions,
    accountId: Id,
    archived: Schema.optional(Schema.Boolean),
    expectedVersion: Version,
    name: Schema.optional(Name),
    statementDueDate: Schema.optional(Schema.NullOr(Schema.String)),
};
const AccountFields = {
    ...AccountSettings,
    currency: Schema.String,
    id: Id,
    initialBalance: Schema.Number,
    kind: AccountKind,
    name: Name,
    version: Version,
};
export const Account = Schema.Struct({ ...AccountFields, archived: Schema.Boolean });
export const CreatedAccount = Schema.Struct(AccountFields);

export const MarkAccountCheckedInput = {
    accountId: Id,
    balance: Schema.Number,
    idempotencyKey: Schema.String,
};
export const AccountCheck = Schema.Struct({
    accountId: Id,
    checked: Schema.Boolean,
    checkedAt: Schema.NullOr(Schema.String),
    currency: Schema.String,
    difference: Schema.Number,
    exact: Schema.Boolean,
    ledgerBalance: Schema.Number,
    version: Version,
});

export const LogTransferInput = {
    amount: Schema.Number,
    date: Schema.optional(Schema.String),
    fromAccountId: Id,
    idempotencyKey: Schema.optional(Schema.String),
    note: Schema.optional(Schema.String),
    timestamp: Schema.optional(Schema.String),
    toAccountId: Id,
    toAmount: Schema.optional(Schema.Number),
};
export const LoggedTransfer = Schema.Struct({
    amount: Schema.Number,
    currency: Schema.String,
    date: Schema.String,
    from: Name,
    id: Id,
    note: Schema.String,
    timestamp: Schema.String,
    to: Name,
    toAmount: Schema.Number,
    toCurrency: Schema.String,
    version: Version,
});

const TransferAccounts = {
    fromAccountId: Schema.optional(Id),
    toAccountId: Schema.optional(Id),
};
export const SearchTransfersInput = {
    ...TransferAccounts,
    cursor: Schema.optional(Cursor.Cursor),
    from: Schema.optional(Schema.String),
    limit: Schema.optional(Schema.Number),
    maxAmount: Schema.optional(Schema.Number),
    minAmount: Schema.optional(Schema.Number),
    query: Schema.optional(Schema.String),
    to: Schema.optional(Schema.String),
};
export const UpdateTransferInput = {
    expectedVersion: Version,
    patch: Schema.Struct({
        ...TransferAccounts,
        amount: Schema.optional(Schema.Number),
        date: Schema.optional(Schema.String),
        destinationFee: Schema.optional(Schema.NullOr(Schema.Number)),
        note: Schema.optional(Schema.NullOr(Schema.String)),
        sourceFee: Schema.optional(Schema.NullOr(Schema.Number)),
        timestamp: Schema.optional(Schema.String),
        toAmount: Schema.optional(Schema.Number),
    }),
    transferId: Id,
};
export const Transfer = Schema.Struct({
    ...LoggedTransfer.fields,
    allocations: Schema.mutable(Schema.Array(Schema.Struct({ amount: Schema.Number, planId: Id }))),
    fees: Schema.mutable(
        Schema.Array(
            Schema.Struct({
                accountId: Schema.NullOr(Id),
                amount: Schema.Number,
                currency: Schema.NullOr(Schema.String),
                id: Id,
                note: Schema.String,
                side: Schema.Literals(["source", "destination"]),
            })
        )
    ),
    from: Schema.NullOr(Name),
    fromAccountId: Id,
    installmentPlanId: Schema.NullOr(Id),
    splitForId: Schema.NullOr(Id),
    to: Schema.NullOr(Name),
    toAccountId: Id,
});
export const Transfers = Schema.Struct({
    nextCursor: Schema.NullOr(Cursor.Cursor),
    transfers: Schema.mutable(Schema.Array(Transfer)),
});

const InstallmentPlan = Schema.Struct({
    account: Name,
    accountId: Id,
    currency: Schema.String,
    id: Id,
    installments: Schema.mutable(
        Schema.Array(
            Schema.Struct({
                amount: Schema.Number,
                dueDate: Schema.String,
                fee: Schema.Number,
                id: Id,
                overdue: Schema.Boolean,
                paid: Schema.Number,
                remaining: Schema.Number,
                status: Schema.Literals(["paid", "partial", "unpaid"]),
                upfront: Schema.Boolean,
            })
        )
    ),
    name: Name,
    paid: Schema.Number,
    priceDifference: Schema.NullOr(Schema.Number),
    purchaseDate: Schema.NullOr(Schema.String),
    purchaseId: Schema.NullOr(Id),
    remaining: Schema.Number,
    total: Schema.Number,
    version: Version,
});
const InstallmentPlans = Schema.mutable(Schema.Array(InstallmentPlan));
export const ListInstallmentsInput = { includePaid: Schema.optional(Schema.Boolean) };
export const Installments = Schema.Struct({
    payments: Schema.mutable(
        Schema.Array(
            Schema.Struct({
                amount: Schema.Number,
                available: Schema.Number,
                currency: Schema.String,
                date: Schema.String,
                from: Schema.NullOr(Name),
                id: Id,
                note: Schema.String,
                planIds: Schema.mutable(Schema.Array(Id)),
                timestamp: Schema.String,
            })
        )
    ),
    plans: InstallmentPlans,
});
export const LinkInstallmentPaymentInput = {
    idempotencyKey: Schema.String,
    installments: Schema.Array(Schema.Struct({ amount: Schema.optional(Schema.Number), installmentId: Id })),
    paymentId: Id,
};
export const LinkedInstallmentPayment = Schema.Struct({
    available: Schema.Number,
    linked: Schema.mutable(Schema.Array(Schema.Struct({ amount: Schema.Number, planId: Id }))),
    paymentId: Id,
    plans: InstallmentPlans,
});

// Restated so the schema does not load the money module; `satisfies` keeps the two in step.
const EVERY = [
    "weekly",
    "days14",
    "days15",
    "firstAndSixteenth",
    "fifteenthAndLast",
    "monthly",
] as const satisfies readonly EveryOption[];
export const CreateInstallmentPurchaseInput = {
    accountId: Id,
    amount: Schema.Number,
    categoryId: Schema.optional(Id),
    count: Schema.optional(Schema.Number),
    currency: Schema.String,
    date: Schema.optional(Schema.String),
    every: Schema.optional(Schema.Literals(EVERY)),
    feeName: Schema.optional(Name),
    firstDueDate: Schema.optional(Schema.String),
    idempotencyKey: Schema.String,
    installments: Schema.optional(
        Schema.Array(
            Schema.Struct({ amount: Schema.Number, dueDate: Schema.String, fee: Schema.optional(Schema.Number) })
        )
    ),
    name: Name,
    paidInstallments: Schema.Number,
    paymentIds: Schema.optional(Schema.Array(Id)),
    timestamp: Schema.optional(Schema.String),
    upfront: Schema.optional(Schema.Number),
};
const InstallmentPurchase = Schema.Struct({
    amount: Schema.Number,
    categoryId: Schema.NullOr(Id),
    currency: Schema.String,
    date: Schema.String,
    id: Id,
    name: Name,
    timestamp: Schema.String,
    version: Version,
});
export const CreatedInstallmentPurchase = Schema.Struct({
    linked: Schema.mutable(Schema.Array(Schema.Struct({ amount: Schema.Number, paymentId: Id }))),
    paidOutside: Schema.Number,
    plan: InstallmentPlan,
    purchase: InstallmentPurchase,
});
export const UpdateInstallmentPlanInput = {
    expectedVersion: Version,
    feeName: Schema.optional(Name),
    installments: Schema.optional(
        Schema.Array(
            Schema.Struct({
                amount: Schema.optional(Schema.Number),
                dueDate: Schema.optional(Schema.String),
                fee: Schema.optional(Schema.Number),
                installmentId: Id,
            })
        )
    ),
    planId: Id,
    purchase: Schema.optional(
        Schema.Struct({
            amount: Schema.optional(Schema.Number),
            categoryId: Schema.optional(Id),
            date: Schema.optional(Schema.String),
            name: Schema.optional(Name),
            timestamp: Schema.optional(Schema.String),
        })
    ),
};
export const UpdatedInstallmentPlan = Schema.Struct({
    plan: InstallmentPlan,
    purchase: Schema.NullOr(InstallmentPurchase),
});

const GoalKind = Schema.Literals(["savings", "payoff"]);
export const CreateGoalInput = {
    accountId: Id,
    idempotencyKey: Schema.String,
    kind: GoalKind,
    name: Name,
    targetAmount: Schema.optional(Schema.Number),
    targetDate: Schema.optional(Schema.String),
};
export const UpdateGoalInput = {
    expectedVersion: Version,
    goalId: Id,
    patch: Schema.Struct({
        name: Schema.optional(Name),
        targetAmount: Schema.optional(Schema.Number),
        targetDate: Schema.optional(Schema.NullOr(Schema.String)),
    }),
};

export const ListGoalsInput = { accountId: Schema.optional(Id) };
export const Goal = Schema.Struct({
    accountId: Id,
    accountName: Schema.NullOr(Name),
    balance: Schema.NullOr(Schema.Number),
    currency: Schema.String,
    exact: Schema.Boolean,
    id: Id,
    kind: GoalKind,
    monthlyPace: Schema.NullOr(Schema.Number),
    name: Name,
    onTrack: Schema.NullOr(Schema.Boolean),
    progress: Schema.NullOr(Schema.Number),
    remaining: Schema.NullOr(Schema.Number),
    startAmount: Schema.Number,
    targetAmount: Schema.Number,
    targetDate: Schema.NullOr(Schema.String),
    version: Version,
});
export const Goals = Schema.Struct({ goals: Schema.mutable(Schema.Array(Goal)) });

export const SetMerchantRuleInput = {
    icon: ArtworkValue,
    imageKey: ArtworkValue,
    categoryId: Id,
    currency: Schema.optional(Schema.String),
    descriptor: Schema.String,
    displayName: Schema.String,
};
export const MerchantRule = Schema.Struct({
    icon: Schema.NullOr(Schema.String),
    imageKey: Schema.NullOr(Schema.String),
    categoryId: Id,
    currency: Schema.NullOr(Schema.String),
    descriptor: Schema.String,
    displayName: Schema.String,
    id: Id,
    match: Schema.String,
});
export const MerchantRules = Schema.Struct({ rules: Schema.mutable(Schema.Array(MerchantRule)) });
export const RemoveMerchantRuleInput = { ruleId: Id };
export const RemovedMerchantRule = Schema.Struct({ removed: Schema.Boolean });
export const UpdateMerchantArtworkInput = {
    currency: Schema.optional(Schema.String),
    descriptor: Schema.String,
    imageKey: Schema.optional(Schema.String),
    website: Schema.optional(Schema.String),
};
export const UpdatedMerchantArtwork = Schema.Struct({ changed: Schema.Number, kept: Schema.Number });
export const MerchantArtworkPage = Schema.Struct({
    ...UpdatedMerchantArtwork.fields,
    nextCursor: Schema.NullOr(Id),
});
export const SearchMerchantsInput = {
    cursor: Schema.optional(Id),
    limit: Schema.optional(Schema.Number),
    query: Schema.String,
};
export const Merchants = Schema.Struct({
    merchants: Schema.mutable(
        Schema.Array(
            Schema.Struct({
                ...FoundMerchant,
                descriptors: Schema.mutable(Schema.Array(Schema.String)),
                displayName: Schema.String,
                lastSeen: Schema.String,
                rule: Schema.NullOr(MerchantRule),
            })
        )
    ),
    nextCursor: Schema.NullOr(Id),
});

export class ManagementError extends Schema.TaggedError<ManagementError>()("ManagementError", {
    message: Schema.String,
}) {}
