import { SEEDED_CATEGORY_NAMES, seededCategoryId } from "@outlayr/money/category-rules";
import { ERASED_BY, ERASED_DATE, isErasedSetting } from "@outlayr/money/erase";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { Docs } from "../_generated/docs";
import { DatabaseReader, DatabaseWriter } from "../_generated/services";
import profileInvitesTable from "../_generated/tables/profileInvites";
import profileMembersTable from "../_generated/tables/profileMembers";
import syncStateTable from "../_generated/tables/syncState";
import type { PushRow, SyncedDoc } from "../sync";
import { era } from "./syncOrder";
import { SYNCED_TABLE_HANDLES } from "./syncTableHandles";
import type { SyncedHandle } from "./syncTableHandles";
import type { FIELDS_BY_TABLE, SyncedTable } from "./syncTables";
import { writeUnion } from "./tableUnion";

type RowTable = Exclude<SyncedTable, "appMeta">;

const NO_DATE = ERASED_DATE.getTime();

const NO_LOOK = { customColor: null, emoji: null, icon: null, imageColor: null, imageKey: null };

const NO_BUDGET = {
    amount: 0,
    amountUsd: null,
    currency: null,
    dateCreated: null,
    green: false,
    name: null,
    rollover: false,
    startDate: null,
    type: 0,
};

/** Left as they are: a random id or a month that a phone's column cannot go without, and that says nothing alone. */
const KEPT = {
    accounts: [],
    budgetPlans: ["categoryId", "month"],
    budgets: [],
    categories: [],
    installmentAllocations: ["planId", "transferId"],
    installmentPlans: ["accountId", "transactionId"],
    installments: ["planId"],
    mainBudget: [],
    outsideMoves: ["accountId"],
    outsidePayments: ["planId"],
    profiles: [],
    savingsGoals: ["accountId"],
    tags: [],
    transactionAttachments: ["transactionId"],
    transactionPhotos: ["transactionId"],
    transactionSplits: ["transactionId"],
    transactionTags: ["tagId", "transactionId"],
    transactions: [],
    transfers: ["fromAccountId", "toAccountId"],
} as const satisfies { readonly [Table in RowTable]: readonly (keyof (typeof FIELDS_BY_TABLE)[Table])[] };

type Blank<Table extends RowTable> = {
    readonly [Field in Exclude<keyof (typeof FIELDS_BY_TABLE)[Table], (typeof KEPT)[Table][number]>]-?: Exclude<
        Docs[Table][Field & keyof Docs[Table]],
        undefined
    >;
};

// A field added to a table must be listed here or in `KEPT`, or this stops compiling.
const BLANK = {
    accounts: {
        ...NO_LOOK,
        archivedAt: null,
        checkedAt: null,
        creditLimit: null,
        currency: "",
        dateCreated: NO_DATE,
        initialBalance: 0,
        initialBalanceDate: NO_DATE,
        initialBalanceUsd: null,
        interestRate: null,
        kind: null,
        loanAutopay: null,
        loanFirstDue: null,
        loanFromAccountId: null,
        loanLender: null,
        loanPayment: null,
        loanPrincipal: null,
        loanTermMonths: null,
        maturityDate: null,
        name: "",
        paymentDay: null,
        sortOrder: 0,
        statementDay: null,
    },
    budgetPlans: { amount: null, currency: null },
    budgets: { ...NO_BUDGET, categoryId: null },
    categories: {
        color: null,
        customName: false,
        dateCreated: null,
        emoji: null,
        icon: null,
        income: false,
        name: null,
        parentId: null,
        preset: null,
        sortOrder: 0,
    },
    installmentAllocations: { amount: 0, dateCreated: NO_DATE },
    installmentPlans: { dateCreated: NO_DATE },
    installments: { amount: 0, dueDate: NO_DATE, sequence: 0 },
    mainBudget: NO_BUDGET,
    outsideMoves: { adjustment: false, amount: 0, amountUsd: null, date: NO_DATE, note: "" },
    outsidePayments: { amount: 0, amountUsd: null, date: NO_DATE },
    profiles: { ...NO_LOOK, dateCreated: NO_DATE, name: "", sortOrder: 0 },
    savingsGoals: {
        currency: "",
        dateCreated: NO_DATE,
        exchangeRate: null,
        name: "",
        sortOrder: 0,
        startAmount: 0,
        startAmountUsd: null,
        targetAmount: 0,
        targetAmountUsd: null,
        targetDate: NO_DATE,
    },
    tags: { color: null, name: "", sortOrder: 0 },
    transactionAttachments: { imageKey: null, name: null, sortOrder: 0 },
    transactionPhotos: { imageColor: null, imageKey: null, sortOrder: 0 },
    transactionSplits: { amount: 0, categoryId: null, sortOrder: 0 },
    transactionTags: {},
    transactions: {
        ...NO_LOOK,
        accountId: null,
        amount: 0,
        amountUsd: null,
        categoryId: null,
        createdBy: null,
        currency: null,
        date: NO_DATE,
        day: NO_DATE,
        details: null,
        exchangeRate: null,
        exchangeRateType: null,
        feeForId: null,
        feeRate: null,
        income: false,
        installmentId: null,
        month: NO_DATE,
        note: "",
        occurrencePeriod: null,
        onceRecurring: false,
        paidVia: null,
        receipt: null,
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: 0,
        transferId: null,
        uncleared: false,
        unreviewed: false,
    },
    transfers: {
        createdBy: null,
        date: NO_DATE,
        dateCreated: NO_DATE,
        day: NO_DATE,
        exchangeRate: null,
        exchangeRateType: null,
        fromAmount: 0,
        fromAmountUsd: null,
        fromCurrency: "",
        installmentPlanId: null,
        month: NO_DATE,
        note: "",
        splitForId: null,
        toAmount: 0,
        toAmountUsd: null,
        toCurrency: "",
    },
} satisfies { readonly [Table in RowTable]: Blank<Table> };

type Clocks = NonNullable<Docs["syncState"]["clocks"]>;

const CLOCKS_KEPT = 20;
/** Under this a clock reads as unchanged, so an ordinary push does not write it again. */
const CLOCK_DRIFT_MS = 1000;

const recordedSkew = (clocks: Clocks | undefined, deviceId: string) =>
    clocks?.find((clock) => clock.deviceId === deviceId)?.skew ?? 0;

/** Leans to the later side by what goes unrecorded: better a row too many kept than one lost. */
export const skewOf = (clocks: Clocks | undefined, deviceId: string) => recordedSkew(clocks, deviceId) + CLOCK_DRIFT_MS;

export const noteClock = Effect.fn("LedgerErasure.noteClock")(function* noteClock(
    ledgerKey: string,
    deviceId: string,
    skew: number
) {
    const state = yield* syncStateOf(ledgerKey);
    const clocks = state?.clocks ?? [];
    if (state === null || Math.abs(recordedSkew(clocks, deviceId) - skew) < CLOCK_DRIFT_MS) {
        return;
    }
    const others = clocks.filter((clock) => clock.deviceId !== deviceId);
    yield* (yield* DatabaseWriter)
        .table(syncStateTable)
        .patch(state._id, { clocks: [{ deviceId, skew }, ...others].slice(0, CLOCKS_KEPT) });
});

export const noteErasedDevices = Effect.fn("LedgerErasure.noteErasedDevices")(function* noteErasedDevices(
    ledgerKey: string,
    writers: ReadonlySet<string>
) {
    const state = yield* syncStateOf(ledgerKey);
    const known = state?.erasedDevices ?? [];
    const found = [...writers].filter((deviceId) => !known.includes(deviceId));
    if (state !== null && found.length > 0) {
        yield* (yield* DatabaseWriter).table(syncStateTable).patch(state._id, { erasedDevices: [...known, ...found] });
    }
});

export const syncStateOf = Effect.fn("LedgerErasure.syncStateOf")(function* syncStateOf(ledgerKey: string) {
    return yield* (yield* DatabaseReader)
        .table(syncStateTable)
        .get("by_user", ledgerKey)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

/** A claimed invite outlives a member who deleted their account, whose membership row went with them. */
export const everShared = Effect.fn("LedgerErasure.everShared")(function* everShared(profileId: string) {
    const reader = yield* DatabaseReader;
    const member = yield* reader
        .table(profileMembersTable)
        .index("by_profileId_and_leftAt", (q) => q.eq("profileId", profileId))
        .first();
    if (Option.isSome(member)) {
        return true;
    }
    const claimed = yield* reader
        .table(profileInvitesTable)
        .index("by_profileId_and_claimedAt", (q) => q.eq("profileId", profileId).gt("claimedAt", null))
        .first();
    return Option.isSome(claimed);
});

interface Stamps {
    readonly restoredAt?: number | null | undefined;
    readonly updatedAt: number;
}

// `skew` turns a device's clock into the server's: a phone an hour behind must not lose what it wrote after the erase.
const writtenBefore = (at: number, row: Stamps, skew: number) =>
    Math.max(row.updatedAt, row.restoredAt ?? 0) + skew < at;

/** Every install gives a default category the same id, so one seeded since the erase takes over the erased row. */
const seededSince = (at: number, dateCreated: number | null, skew: number) => (dateCreated ?? 0) + skew >= at;

const startingCategories: ReadonlySet<string> = new Set(
    (["expense", "income"] as const).flatMap((kind) =>
        SEEDED_CATEGORY_NAMES[kind].map((name) => seededCategoryId(name, kind === "income"))
    )
);

/** One nobody edited, which devices send as the oldest version. No erase covers it: it says nothing of the person. */
const isUntouchedStarter = (row: PushRow) =>
    row.table === "categories" && row.updatedAt === 0 && row.deletedAt === null && startingCategories.has(row.localId);

/** Also a row the erase covered and someone edited later, unless they brought it back on purpose. */
export function predates(at: number, row: SyncedDoc, skew: number): boolean {
    if ("key" in row) {
        return isErasedSetting(row.key) && row.value !== null && writtenBefore(at, row, skew);
    }
    const broughtBack =
        (row.restoredAt ?? 0) + skew >= at || ("parentId" in row && seededSince(at, row.dateCreated, skew));
    return writtenBefore(at, row, skew) || (row._creationTime < at && !broughtBack);
}

export const isBlank = (row: SyncedDoc) => "deletedAt" in row && row.deletedAt !== null && row.deviceId === ERASED_BY;

/**
 * Whether a pushed row was there when the person erased, however late it arrives. One the server still holds live is
 * left to the erase, which has not reached it yet and blanks it with whatever was written since.
 */
export function refusedByErasure(erasedAt: number, row: PushRow, existing: SyncedDoc | null, skew: number): boolean {
    if (!writtenBefore(erasedAt, row, skew) || isUntouchedStarter(row)) {
        return false;
    }
    if (row.table === "appMeta") {
        return isErasedSetting(row.localId);
    }
    return existing === null || ("deletedAt" in existing && existing.deletedAt !== null);
}

/**
 * Whether an old row is here on purpose, not left over from what was erased. An install that can't say it brought a
 * ledger is known by the device: one that wrote nothing the erase took has its own.
 */
export function broughtSince(
    erasedAt: number,
    {
        broughtAt,
        deviceId,
        sentAt,
    }: { readonly broughtAt?: number; readonly deviceId: string; readonly sentAt?: number },
    { erasedDevices, skew }: { readonly erasedDevices: readonly string[] | undefined; readonly skew: number }
): boolean {
    if (sentAt === undefined) {
        return erasedDevices?.includes(deviceId) !== true;
    }
    return broughtAt !== undefined && broughtAt + skew >= erasedAt;
}

/** A device sending back the very tombstone it was given. Older builds do, after filling in a missing currency. */
export const echoesBlank = (row: PushRow, existing: SyncedDoc | null) =>
    existing !== null &&
    isBlank(existing) &&
    "deletedAt" in existing &&
    row.deletedAt === existing.deletedAt &&
    row.updatedAt === existing.updatedAt;

/**
 * Phones have no `restoredAt` on some tables, categories among them, so the server keeps it for them. Without it a
 * default category or a backup's row could never leave its tombstone, and a later edit of it would lose to it.
 */
export function withRestoredAt<Row extends PushRow>(
    erasedAt: number,
    row: Row,
    existing: SyncedDoc | null,
    from: { readonly brought: boolean; readonly now: number; readonly skew: number }
): Row {
    if (row.table === "appMeta" || row.deletedAt !== null) {
        return row;
    }
    const restoredAt = row.restoredAt ?? 0;
    if (existing === null) {
        // An erase still going through the ledger would take it for one of the old ones.
        const isOld = (from.brought || isUntouchedStarter(row)) && writtenBefore(erasedAt, row, from.skew);
        return isOld ? { ...row, restoredAt: Math.max(restoredAt, from.now) } : row;
    }
    if (!("deletedAt" in existing)) {
        return row;
    }
    if (existing.deletedAt === null) {
        return { ...row, restoredAt: Math.max(restoredAt, existing.restoredAt ?? 0) || null };
    }
    const seeded =
        isUntouchedStarter(row) ||
        (row.table === "categories" && seededSince(erasedAt, row.fields.dateCreated, from.skew));
    const lifts = isBlank(existing) && (from.brought || seeded || restoredAt + from.skew >= erasedAt);
    return lifts ? { ...row, restoredAt: Math.max(restoredAt, from.now, era(existing) + 1) } : row;
}

/** Leaves a tombstone with nothing in it, which every device takes over its own copy. */
export const blankRow = Effect.fn("LedgerErasure.blankRow")(function* blankRow(
    table: SyncedTable,
    existing: SyncedDoc,
    stamp: { readonly now: number; readonly seq: number }
) {
    const rows = yield* writeUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[table]);
    // One tick later, not now: a phone with a slow clock must still be able to write over a setting.
    const written = { deviceId: ERASED_BY, seq: stamp.seq, updatedAt: existing.updatedAt + 1 };
    if (table === "appMeta") {
        yield* rows.patch(existing._id, { ...written, value: null });
        return;
    }
    yield* rows.patch(existing._id, {
        ...BLANK[table],
        ...(table === "transactions" && { imageUri: null }),
        ...written,
        deletedAt: Math.max(stamp.now, "deletedAt" in existing ? era(existing) : 0),
        restoredAt: null,
    });
});

/** The same tombstone in place of a pushed row. Its stamps beat the copy the device still holds. */
export function blankPush(row: PushRow, existing: SyncedDoc | null, now: number): PushRow {
    const updatedAt = Math.max(row.updatedAt, existing?.updatedAt ?? 0) + 1;
    if (row.table === "appMeta") {
        return { ...row, fields: { value: null }, updatedAt };
    }
    // SAFETY: `BLANK` holds values of the same table's own fields.
    return {
        ...row,
        deletedAt: Math.max(now, era(row), existing !== null && "deletedAt" in existing ? era(existing) : 0),
        fields: { ...row.fields, ...BLANK[row.table] },
        restoredAt: null,
        updatedAt,
    } as PushRow;
}
