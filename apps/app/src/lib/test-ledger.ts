import type { Doc, Id, TableNames } from "@outlayr/backend/convex/_generated/dataModel";

import type { LedgerBooks, RateRow } from "./ledger-books";

let sequence = 0;

export const docOf = <Table extends TableNames>(row: Omit<Doc<Table>, "_creationTime" | "_id">): Doc<Table> => {
    sequence += 1;
    // SAFETY: Id is a brand over string; Convex mints real ids, so a fixture has to name one.
    const _id = `doc-${sequence}` as Id<Table>;
    return { _creationTime: 0, _id, ...row } as Doc<Table>;
};

type Row<Table extends TableNames> = Omit<Doc<Table>, "_creationTime" | "_id">;

const SYNC_DEFAULTS = {
    deletedAt: null,
    deviceId: "device",
    seq: 1,
    updatedAt: 0,
    userId: "owner",
} as const;

let envelopeSequence = 0;

export const envelope = (localId: string, seq?: number) => {
    envelopeSequence += 1;
    return {
        deletedAt: null,
        deviceId: "device",
        localId,
        seq: seq ?? envelopeSequence,
        updatedAt: 0,
        userId: "owner",
    };
};

const transactionDefaults = {
    ...SYNC_DEFAULTS,
    accountId: null,
    amount: 0,
    amountUsd: null,
    categoryId: null,
    currency: "USD",
    customColor: null,
    date: 0,
    day: 0,
    details: null,
    emoji: null,
    exchangeRate: null,
    exchangeRateType: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    income: false,
    month: 0,
    note: "",
    onceRecurring: false,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: 0,
} satisfies Omit<Row<"transactions">, "localId">;

export const transactionRow = (
    fields: Partial<Row<"transactions">> & Pick<Row<"transactions">, "localId">
): Doc<"transactions"> => docOf<"transactions">({ ...transactionDefaults, ...fields });

const categoryDefaults = {
    ...SYNC_DEFAULTS,
    color: null,
    dateCreated: 0,
    emoji: null,
    icon: null,
    income: false,
    name: null,
    parentId: null,
    sortOrder: 0,
} satisfies Omit<Row<"categories">, "localId">;

export const categoryRow = (
    fields: Partial<Row<"categories">> & Pick<Row<"categories">, "localId">
): Doc<"categories"> => docOf<"categories">({ ...categoryDefaults, ...fields });

const accountDefaults = {
    ...SYNC_DEFAULTS,
    currency: "USD",
    customColor: null,
    dateCreated: 0,
    emoji: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    initialBalance: 0,
    initialBalanceDate: 0,
    initialBalanceUsd: null,
    name: "",
    sortOrder: 0,
} satisfies Omit<Row<"accounts">, "localId">;

export const accountRow = (fields: Partial<Row<"accounts">> & Pick<Row<"accounts">, "localId">): Doc<"accounts"> =>
    docOf<"accounts">({ ...accountDefaults, ...fields });

const budgetDefaults = {
    ...SYNC_DEFAULTS,
    amount: 0,
    amountUsd: null,
    categoryId: null,
    currency: "USD",
    dateCreated: 0,
    green: false,
    name: null,
    rollover: false,
    startDate: null,
    type: 0,
} satisfies Omit<Row<"budgets">, "localId">;

export const budgetRow = (fields: Partial<Row<"budgets">> & Pick<Row<"budgets">, "localId">): Doc<"budgets"> =>
    docOf<"budgets">({ ...budgetDefaults, ...fields });

const transferDefaults = {
    ...SYNC_DEFAULTS,
    date: 0,
    dateCreated: 0,
    day: 0,
    exchangeRate: null,
    exchangeRateType: null,
    fromAccountId: "",
    fromAmount: 0,
    fromAmountUsd: null,
    fromCurrency: "USD",
    month: 0,
    note: "",
    toAccountId: "",
    toAmount: 0,
    toAmountUsd: null,
    toCurrency: "USD",
} satisfies Omit<Row<"transfers">, "localId">;

export const transferRow = (fields: Partial<Row<"transfers">> & Pick<Row<"transfers">, "localId">): Doc<"transfers"> =>
    docOf<"transfers">({ ...transferDefaults, ...fields });

const transactionSplitDefaults = {
    ...SYNC_DEFAULTS,
    amount: 0,
    categoryId: null,
    sortOrder: 0,
    transactionId: "",
} satisfies Omit<Row<"transactionSplits">, "localId">;

export const transactionSplitRow = (
    fields: Partial<Row<"transactionSplits">> & Pick<Row<"transactionSplits">, "localId">
): Doc<"transactionSplits"> => docOf<"transactionSplits">({ ...transactionSplitDefaults, ...fields });

const installmentPlanDefaults = {
    ...SYNC_DEFAULTS,
    accountId: "",
    dateCreated: 0,
    transactionId: "",
} satisfies Omit<Row<"installmentPlans">, "localId">;

export const installmentPlanRow = (
    fields: Partial<Row<"installmentPlans">> & Pick<Row<"installmentPlans">, "localId">
): Doc<"installmentPlans"> => docOf<"installmentPlans">({ ...installmentPlanDefaults, ...fields });

const installmentDefaults = {
    ...SYNC_DEFAULTS,
    amount: 0,
    dueDate: 0,
    planId: "",
    sequence: 0,
} satisfies Omit<Row<"installments">, "localId">;

export const installmentRow = (
    fields: Partial<Row<"installments">> & Pick<Row<"installments">, "localId">
): Doc<"installments"> => docOf<"installments">({ ...installmentDefaults, ...fields });

const outsidePaymentDefaults = {
    ...SYNC_DEFAULTS,
    amount: 0,
    amountUsd: null,
    date: 0,
    planId: "",
} satisfies Omit<Row<"outsidePayments">, "localId">;

export const outsidePaymentRow = (
    fields: Partial<Row<"outsidePayments">> & Pick<Row<"outsidePayments">, "localId">
): Doc<"outsidePayments"> => docOf<"outsidePayments">({ ...outsidePaymentDefaults, ...fields });

const outsideMoveDefaults = {
    ...SYNC_DEFAULTS,
    accountId: "",
    amount: 0,
    amountUsd: null,
    date: 0,
    note: "",
} satisfies Omit<Row<"outsideMoves">, "localId">;

export const outsideMoveRow = (
    fields: Partial<Row<"outsideMoves">> & Pick<Row<"outsideMoves">, "localId">
): Doc<"outsideMoves"> => docOf<"outsideMoves">({ ...outsideMoveDefaults, ...fields });

export const ledgerBooks = (books: Partial<LedgerBooks> = {}): LedgerBooks => ({
    accounts: [],
    appMeta: [],
    budgetPlans: [],
    budgets: [],
    categories: [],
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    savingsGoals: [],
    transactionSplits: [],
    transactions: [],
    transfers: [],
    ...books,
});

export const rateRow = ({
    date,
    quote,
    rate,
    ...rest
}: Pick<RateRow, "date" | "quote" | "rate"> &
    Partial<Pick<RateRow, "_creationTime" | "_id" | "fetchedAt" | "rateType" | "source">>): RateRow => ({
    _creationTime: rest._creationTime ?? 0,
    _id: rest._id ?? `rate-${quote}-${date}`,
    date,
    fetchedAt: rest.fetchedAt ?? 0,
    quote,
    rate,
    rateType: rest.rateType ?? "official",
    source: rest.source ?? "frankfurter",
});
