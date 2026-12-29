import { SEEDED_CATEGORY_NAMES, seededCategoryId, SUGGESTED_CATEGORY_PRESETS } from "@outlayr/money/category-rules";
import { ERASED_BY, ERASED_DATE, isErasedSetting } from "@outlayr/money/erase";
import { occurrenceId } from "@outlayr/money/occurrence";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { Docs } from "../_generated/docs";
import { DatabaseReader, DatabaseWriter } from "../_generated/services";
import categoriesTable from "../_generated/tables/categories";
import dataErasuresTable from "../_generated/tables/dataErasures";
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
        statementDueOn: null,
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

/** Until its rows are gone, a profile no one ever shared must stay that way, or the erase would take a friend's too. */
export const isBeingErased = Effect.fn("LedgerErasure.isBeingErased")(function* isBeingErased(
    ownerId: string,
    profileId: string
) {
    const job = yield* (yield* DatabaseReader)
        .table(dataErasuresTable)
        .index("by_userId", (q) => q.eq("userId", ownerId))
        .first();
    const isUnderWay = Option.exists(job, ({ stage }) => stage === "access" || stage === "ledgers");
    return isUnderWay && !(yield* everShared(profileId));
});

interface Stamps {
    readonly restoredAt?: number | null | undefined;
    readonly updatedAt: number;
}

/** When a ledger was erased, and the clocks its devices had by then, to age what they had written. */
export interface Erasure {
    readonly at: number;
    readonly clocks: Clocks | undefined;
}

export const erasureOf = (state: Docs["syncState"]): Erasure | null =>
    state.erasedAt === undefined ? null : { at: state.erasedAt, clocks: state.erasedClocks };

// `skew` turns a device's clock into the server's: a phone an hour behind must not lose what it wrote after the erase.
const lastWritten = (row: Stamps, skew: number) => Math.max(row.updatedAt, row.restoredAt ?? 0) + skew;

/**
 * What marks a row the server lets in after an erase. Never earlier than the erase, which would have refused it, nor
 * later than now, or the next erase would leave it for a clock that runs ahead.
 */
export const letIn = (
    { at }: Erasure,
    row: Stamps,
    {
        broughtAt = 0,
        now,
        skew,
    }: { readonly broughtAt?: number | undefined; readonly now: number; readonly skew: number }
) => ({ sinceErase: at, writtenAt: Math.max(at, Math.min(now, Math.max(lastWritten(row, skew), broughtAt + skew))) });

const NOT_LET_IN = { sinceErase: undefined, writtenAt: undefined };

const restoredSince = (at: number, row: Pick<Stamps, "restoredAt">, skew: number) => (row.restoredAt ?? 0) + skew >= at;

/** Every install gives a default category the same id, so one seeded since the erase takes over the erased row. */
const seededSince = (at: number, dateCreated: number | null, skew: number) => (dateCreated ?? 0) + skew >= at;

const STARTERS = (["expense", "income"] as const).flatMap((kind) =>
    SEEDED_CATEGORY_NAMES[kind].map((name, sortOrder) => {
        const income = kind === "income";
        const look = SUGGESTED_CATEGORY_PRESETS[kind].find((preset) => preset.name === name);
        return {
            fields: {
                color: look?.color ?? null,
                customName: false,
                emoji: null,
                icon: look?.icon ?? null,
                income,
                parentId: null,
                preset: name,
                sortOrder,
            },
            id: seededCategoryId(name, income),
        };
    })
);

const starterIds: ReadonlySet<string> = new Set(STARTERS.map(({ id }) => id));

/** One nobody edited, which devices send as the oldest version. No erase covers it: it says nothing of the person. */
const isUntouchedStarter = (row: PushRow) =>
    row.table === "categories" && row.updatedAt === 0 && row.deletedAt === null && starterIds.has(row.localId);

const isErased = (row: SyncedDoc) => row.deviceId === ERASED_BY;

export const isBlank = (row: SyncedDoc) =>
    isErased(row) && ("key" in row ? row.value === null : "deletedAt" in row && row.deletedAt !== null);

/**
 * Whether a stored row is one the erase still has to take: also one it covered and someone edited later, unless they
 * brought it back on purpose. A row stored since then was let in by the push, whatever its age.
 */
export function isOwed({ at, clocks }: Erasure, row: SyncedDoc): boolean {
    if (isErased(row) || (row.sinceErase ?? 0) >= at) {
        return false;
    }
    const skew = skewOf(clocks, row.deviceId);
    const isOld = (row.writtenAt ?? lastWritten(row, skew)) < at;
    if ("key" in row) {
        return isOld && row.value !== null && isErasedSetting(row.key);
    }
    const broughtBack = restoredSince(at, row, skew) || ("parentId" in row && seededSince(at, row.dateCreated, skew));
    return isOld || (row._creationTime < at && !broughtBack);
}

interface Pushed {
    /** Here on purpose, by adopting a ledger or restoring a backup. */
    readonly brought: boolean;
    readonly skew: number;
}

const startedSince = (at: number, existing: SyncedDoc | null) =>
    existing !== null && "parentId" in existing && (existing.dateCreated ?? 0) >= at ? existing.dateCreated : null;

/** Whether a category is one the erase left, or one a device seeded since, and not a copy of the old one. */
const isNewStarter = (at: number, row: PushRow, existing: SyncedDoc | null, skew: number) =>
    row.table === "categories" &&
    (isUntouchedStarter(row) ||
        seededSince(at, row.fields.dateCreated, skew) ||
        (row.fields.dateCreated !== null && row.fields.dateCreated === startedSince(at, existing)));

/** Whether a pushed row is, or edits, something the person erased. `existing` is what the erase left of it. */
export function refusedByErasure(
    at: number,
    row: PushRow,
    existing: SyncedDoc | null,
    { brought, skew }: Pushed
): boolean {
    if (brought || isNewStarter(at, row, existing, skew)) {
        return false;
    }
    if (lastWritten(row, skew) < at) {
        return row.table !== "appMeta" || isErasedSetting(row.localId);
    }
    // A setting and a month's plan are written whole, so one written since holds nothing of the old one.
    const isWhole = row.table === "appMeta" || row.table === "budgetPlans";
    const tookItsPlace = existing !== null && (isErased(existing) || startedSince(at, existing) !== null);
    return !isWhole && tookItsPlace && !restoredSince(at, row, skew);
}

/** A copy of what was erased is always older than what is in its place, which is one tick past the last version. */
const copiesErased = (row: PushRow, existing: SyncedDoc | null) =>
    existing !== null &&
    isErased(existing) &&
    // The ledger of someone who never saw this one has the starting categories too.
    (!starterIds.has(row.localId) || row.updatedAt < existing.updatedAt);

/**
 * Whether an old row is here on purpose, not left over from what was erased. An older build can't say it brought a
 * ledger, so the row and the device tell: no copy of an erased row, from a phone that wrote nothing the erase took.
 */
export function broughtSince(
    at: number,
    {
        broughtAt,
        deviceId,
        sentAt,
    }: { readonly broughtAt?: number; readonly deviceId: string; readonly sentAt?: number },
    { erasedDevices, skew }: { readonly erasedDevices: readonly string[] | undefined; readonly skew: number },
    row: PushRow,
    existing: SyncedDoc | null
): boolean {
    if (sentAt === undefined) {
        const isBrowser = deviceId.startsWith("web-");
        return !isBrowser && erasedDevices?.includes(deviceId) !== true && !copiesErased(row, existing);
    }
    return broughtAt !== undefined && broughtAt + skew >= at;
}

/**
 * The entry a new one was made from: the charge before it in its schedule, or the purchase a card fee is for. A device
 * moves a schedule on after its charges, so the charge before is in the same push.
 */
export const madeFrom = (row: PushRow, pushed: readonly PushRow[]): PushRow | null => {
    if (row.table !== "transactions") {
        return null;
    }
    const { date, feeForId, onceRecurring } = row.fields;
    if (feeForId != null) {
        return (
            pushed.find((other) => other.table === row.table && other.localId === feeForId) ?? {
                ...row,
                localId: feeForId,
            }
        );
    }
    const day = new Date(date);
    const isBefore = (other: PushRow) =>
        other.table === "transactions" &&
        other.fields.onceRecurring &&
        other.fields.date < date &&
        occurrenceId(other.localId, day) === row.localId;
    return onceRecurring ? (pushed.find(isBefore) ?? null) : null;
};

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
export function overErased(
    row: PushRow,
    existing: SyncedDoc | null,
    { at, now }: { readonly at: number; readonly now: number }
): PushRow {
    if (existing === null) {
        return row;
    }
    // What the erase left loses to anything the person does since, whatever clock they do it by.
    const updatedAt = isErased(existing) ? Math.max(row.updatedAt, existing.updatedAt + 1) : row.updatedAt;
    if (row.table === "appMeta" || !("deletedAt" in existing)) {
        return { ...row, updatedAt };
    }
    const kept = Math.max(row.restoredAt ?? 0, existing.restoredAt ?? 0) || null;
    if (!isErased(existing)) {
        return existing.deletedAt === null ? { ...row, restoredAt: kept } : row;
    }
    const since = era(existing) + 1;
    const stamps =
        row.deletedAt === null
            ? { deletedAt: null, restoredAt: Math.max(kept ?? 0, isBlank(existing) ? now : 0, since) }
            : { deletedAt: Math.max(row.deletedAt, since), restoredAt: since };
    if (row.table === "categories") {
        const dateCreated = Math.max(row.fields.dateCreated ?? 0, at);
        return { ...row, ...stamps, fields: { ...row.fields, dateCreated }, updatedAt };
    }
    return { ...row, ...stamps, updatedAt };
}

interface Stamp {
    readonly at: number;
    readonly seq: number;
}

/** Leaves a tombstone with nothing in it, which every device takes over its own copy. */
export const blankRow = Effect.fn("LedgerErasure.blankRow")(function* blankRow(
    table: SyncedTable,
    existing: SyncedDoc,
    { at, seq }: Stamp
) {
    const rows = yield* writeUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[table]);
    // One tick later, not now: a phone with a slow clock must still be able to write over a setting.
    const written = { ...NOT_LET_IN, deviceId: ERASED_BY, seq, updatedAt: existing.updatedAt + 1 };
    if (table === "appMeta") {
        yield* rows.patch(existing._id, { ...written, value: null });
        return;
    }
    yield* rows.patch(existing._id, {
        ...BLANK[table],
        ...(table === "transactions" && { imageUri: null }),
        ...written,
        // The moment of the erase, however late it gets here, so what a person deletes since comes after it.
        deletedAt: Math.max(at, "deletedAt" in existing ? era(existing) : 0),
        restoredAt: null,
    });
});

/** The same tombstone for a pushed row the server never had. Its stamps beat the copy the device still holds. */
export function blankPush(row: PushRow, at: number): PushRow {
    const updatedAt = row.updatedAt + 1;
    if (row.table === "appMeta") {
        return { ...row, fields: { value: null }, updatedAt };
    }
    // SAFETY: `BLANK` holds values of the same table's own fields.
    return {
        ...row,
        deletedAt: Math.max(at, era(row)),
        fields: { ...row.fields, ...BLANK[row.table] },
        restoredAt: null,
        updatedAt,
    } as PushRow;
}

/** Sends a device what the server has in place of the row it pushed, as the later version of the two. */
export const outrank = Effect.fn("LedgerErasure.outrank")(function* outrank(
    existing: SyncedDoc,
    row: PushRow,
    { erasure, now, seq }: { readonly erasure: Erasure; readonly now: number; readonly seq: number }
) {
    const stamps = {
        seq,
        // Its own time is kept first, for the next erase to go by.
        ...(!isErased(existing) &&
            existing.sinceErase === undefined &&
            letIn(erasure, existing, { now, skew: skewOf(erasure.clocks, existing.deviceId) })),
        updatedAt: Math.max(existing.updatedAt, row.updatedAt + 1),
    };
    const rows = yield* writeUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[row.table]);
    if (row.table === "appMeta" || !("deletedAt" in existing) || era(row) < era(existing) || era(row) === 0) {
        yield* rows.patch(existing._id, stamps);
        return;
    }
    yield* rows.patch(existing._id, {
        ...stamps,
        ...(existing.deletedAt === null ? { restoredAt: era(row) + 1 } : { deletedAt: era(row) }),
    });
});

/**
 * Leaves the starting categories as a new account has them, so an erase needs no device to put them back. One the
 * person already changed or deleted since stays theirs. Answers the next `seq`.
 */
export const putBackStarters = Effect.fn("LedgerErasure.putBackStarters")(function* putBackStarters(
    userId: string,
    { at, seq }: Stamp,
    names: ReadonlyMap<string, string>
) {
    const reader = yield* DatabaseReader;
    const table = (yield* DatabaseWriter).table(categoriesTable);
    let nextSeq = seq;
    for (const { fields, id } of STARTERS) {
        const existing = yield* reader
            .table(categoriesTable)
            .get("by_user_and_localId", userId, id)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
        if (existing !== null && !isBlank(existing)) {
            continue;
        }
        const starter = {
            ...fields,
            // As late as the erase, which tells an edit of this one from an edit of the one that was erased.
            dateCreated: at,
            deletedAt: null,
            deviceId: ERASED_BY,
            name: names.get(id) ?? fields.preset,
            seq: nextSeq,
            ...NOT_LET_IN,
        };
        yield* existing === null
            ? table.insert({ ...starter, localId: id, restoredAt: null, updatedAt: 0, userId })
            : table.patch(existing._id, { ...starter, restoredAt: era(existing) + 1 });
        nextSeq += 1;
    }
    return nextSeq;
});
