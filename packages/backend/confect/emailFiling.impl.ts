import type { Document, QueryInitializer } from "@confect/server";
import { isPerson } from "@outlayr/money/account-kind";
import { EMAIL_ENTRY_PREFIX } from "@outlayr/money/contract";
import { decimalsFor } from "@outlayr/money/currency";
import { entryRow } from "@outlayr/money/entry-row";
import { DAY_MS, isoDay, wall, zoneCalendar } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import type { RateLookup } from "@outlayr/money/rates";
import { roundMoney } from "@outlayr/money/round";
import { feeColumns, freezeTransfer, legColumns } from "@outlayr/money/transfer-row";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { AccountsDoc, EmailEntriesDoc, TransactionsDoc, TransfersDoc } from "./_generated/docs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import bankAccountsTable from "./_generated/tables/bankAccounts";
import bankEntriesTable from "./_generated/tables/bankEntries";
import categoriesTable from "./_generated/tables/categories";
import convertedPaymentsTable from "./_generated/tables/convertedPayments";
import emailEntriesTable from "./_generated/tables/emailEntries";
import transactionsTable from "./_generated/tables/transactions";
import transfersTable from "./_generated/tables/transfers";
import {
    EXCHANGE_LANDS_MS,
    feeOf,
    fitsCurrency,
    HOUR_MS,
    matchEmailAccount,
    momentOf,
    moneyOf,
    namesOf,
    PAIR_NAMED_MS,
    referenceOf,
    SAME_MOMENT_MS,
    sameMove,
    totalOf,
} from "./emailFiling";
import type { Half, Money, Named } from "./emailFiling";
import spec from "./emailFiling.spec";
import { optionalUserId, requireUserId } from "./lib/auth";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { dieAsConvexError } from "./lib/convexError";
import type { EmailRead } from "./lib/emailRead";
import { editedLocally, restoreStamp } from "./lib/entryEdits";
import { categoryMemory, createCategory } from "./lib/filingCategory";
import type { FilingCategory } from "./lib/filingCategory";
import { BANK_DEVICE_ID, EMAIL_DEVICE_ID } from "./lib/filingDevices";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { stateOf } from "./lib/mailState";
import { writeRates } from "./lib/mcpManagement";
import { alertReviewQueue } from "./lib/reviewAlert";
import { needsReview } from "./lib/reviewPush";
import { sameMerchant } from "./lib/sameMerchant";
import { MAX_AMOUNT } from "./lib/sanitizeLimits";
import { refuseWhileDeleting, seqCounter } from "./lib/syncGuards";
import { emitEntriesFiled } from "./lib/webhookEvents";
import type { FiledEntry } from "./lib/webhookEvents";
import { fold, keyedLocalId, MEMORY_WINDOW } from "./mcpEntries";
import { zoneOffset } from "./mcpLedger.impl";

// Everything an email can be matched with sits this close to it: an exchange waits a week for its arrival.
const WINDOW_MS = EXCHANGE_LANDS_MS + DAY_MS;
// The spans bank filing already uses for a bank's day-only dates and for a scheduled charge.
const BANK_SPAN_MS = 3 * DAY_MS;
const SCHEDULED_SPAN_MS = 4 * DAY_MS;
const SCHEDULED_PRICE_BAND = { max: 2, min: 0.5 } as const;
// Someone typing a purchase in does it after paying, rarely more than a few hours later.
const TYPED_LATE_MS = 3 * HOUR_MS;
const REVERSAL_SPAN_MS = 3 * DAY_MS;
const REFERENCED_REVERSAL_MS = 30 * DAY_MS;
const QUESTIONS = 50;
const SOURCES = 200;

const FEE_WORD = new Map([
    ["de", "Gebühr"],
    ["es", "Comisión"],
    ["fr", "Frais"],
    ["pt", "Taxa"],
]);

const orNull = <A>(effect: Effect.Effect<A, Document.DocumentDecodeError | QueryInitializer.GetByIndexFailure>) =>
    effect.pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));

interface Filing {
    accounts: readonly AccountsDoc[];
    categories: FilingCategory[];
    filed: { entries: FiledEntry[]; instants: number[]; written: number };
    lookup: RateLookup;
    now: number;
    offsetAt: OffsetAt;
    seq: number;
    userId: string;
}

interface Nearby {
    records: EmailEntriesDoc[];
    rows: TransactionsDoc[];
    transfers: readonly TransfersDoc[];
}

interface Email {
    bank: string;
    concept: string;
    date: number;
    fee: number;
    key: string;
    kind: "exchange" | "in" | "out";
    localTime: string | null;
    money: Money | null;
    name: string;
    other: Named;
    ownId: string | null;
    person: boolean;
    received: Money | null;
    reference: string | null;
    toSelf: boolean | null;
    trust: "unverified" | "verified";
    userId: string;
}

const skipped = <Reason extends string>(reason: Reason) => ({ kind: "skipped" as const, reason });

const nextSeq = (filing: Filing) => filing.seq + filing.filed.written;

const openFiling = Effect.fn("EmailFiling.open")(function* openFiling(userId: string) {
    const reader = yield* DatabaseReader;
    const [categoryRows, accounts] = yield* Effect.all(
        [
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const now = yield* Clock.currentTimeMillis;
    const counter = yield* seqCounter(userId);
    const filing: Filing = {
        accounts,
        categories: categoryRows.filter((category) => category.deletedAt === null),
        filed: { entries: [], instants: [], written: 0 },
        lookup: yield* writeRates(),
        now,
        offsetAt: yield* zoneOffset(userId, now),
        seq: counter.nextSeq,
        userId,
    };
    return { counter, filing };
});

const finishFiling = Effect.fn("EmailFiling.finish")(function* finishFiling(
    filing: Filing,
    counter: Effect.Success<ReturnType<typeof seqCounter>>
) {
    const { entries, instants, written } = filing.filed;
    if (written === 0) {
        return;
    }
    yield* counter.advanceTo(counter.nextSeq + written);
    yield* scheduleCellRefresh(filing.userId, counter.cells, instants);
    yield* emitEntriesFiled(filing.userId, entries, filing.now);
    yield* scheduleBudgetAlertCheck(filing.userId);
    const recent = entries.filter((entry) => needsReview(entry.date, filing.now)).length;
    if (recent > 0) {
        yield* alertReviewQueue(filing.userId, recent, filing.now);
    }
});

const nearbyOf = Effect.fn("EmailFiling.nearby")(function* nearbyOf(userId: string, date: number) {
    const reader = yield* DatabaseReader;
    const from = date - WINDOW_MS;
    const until = date + WINDOW_MS;
    const [records, rows, transfers] = yield* Effect.all(
        [
            reader
                .table(emailEntriesTable)
                .index("by_userId_and_date", (q) => q.eq("userId", userId).gte("date", from).lte("date", until))
                .collect(),
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).gte("date", from).lte("date", until)
                )
                .collect(),
            reader
                .table(transfersTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).gte("date", from).lte("date", until)
                )
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const nearby: Nearby = { records: [...records], rows: [...rows], transfers };
    return nearby;
});

const rowOf = Effect.fn("EmailFiling.row")(function* rowOf(userId: string, localId: string) {
    return yield* (yield* DatabaseReader)
        .table(transactionsTable)
        .get("by_user_and_localId", userId, localId)
        .pipe(orNull);
});

const recordsOfRow = Effect.fn("EmailFiling.recordsOfRow")(function* recordsOfRow(userId: string, localId: string) {
    return yield* (yield* DatabaseReader)
        .table(emailEntriesTable)
        .index("by_userId_and_localId", (q) => q.eq("userId", userId).eq("localId", localId))
        .collect();
});

const patchRecord = Effect.fn("EmailFiling.patchRecord")(function* patchRecord(
    nearby: Nearby | null,
    record: EmailEntriesDoc,
    change: Partial<Omit<EmailEntriesDoc, "_creationTime" | "_id">>
) {
    yield* (yield* DatabaseWriter).table(emailEntriesTable).patch(record._id, change);
    const next = { ...record, ...change };
    if (nearby !== null) {
        nearby.records = nearby.records.map((known) => (known._id === record._id ? next : known));
    }
    return next;
});

const sameHolder = (record: EmailEntriesDoc, email: Email) =>
    record.accountId === null || email.ownId === null
        ? sameMerchant(record.bank, email.bank)
        : record.accountId === email.ownId;

const sameAmount = (left: Money | null, right: Money | null) =>
    left === null || right === null ? left === right : left.amount === right.amount && left.currency === right.currency;

// The user's bank can send one email twice under two keys. The reference settles it either way; without one, only the
// same minute on the bank's clock does, because two equal purchases an hour apart are ordinary.
const repeatOf = (nearby: Nearby, email: Email) =>
    nearby.records.find((record) => {
        if (
            record.kind !== email.kind ||
            !sameAmount(record.money, email.money) ||
            !sameAmount(record.received, email.received) ||
            !sameHolder(record, email)
        ) {
            return false;
        }
        if (record.reference !== null && email.reference !== null) {
            return record.reference === email.reference;
        }
        const row = nearby.rows.find((candidate) => candidate.localId === record.localId);
        // A name the user changed says nothing about which purchase this is.
        const renamed = row === undefined || row.updatedAt !== record.stamp || record.origin === "linked";
        if (!renamed && email.name !== "" && !sameMerchant(row.note, email.name)) {
            return false;
        }
        return record.localTime === null && email.localTime === null
            ? record.date === email.date
            : record.localTime === email.localTime;
    }) ?? null;

const writeRecord = Effect.fn("EmailFiling.writeRecord")(function* writeRecord(
    nearby: Nearby,
    email: Email,
    link: Pick<EmailEntriesDoc, "localId" | "origin" | "stamp" | "transferId">,
    accountId = email.ownId
) {
    const fields = {
        accountId,
        bank: email.bank,
        date: email.date,
        elsewhere: email.other.elsewhere,
        fee: email.fee,
        key: email.key,
        kind: email.kind,
        localTime: email.localTime,
        money: email.money,
        otherId: email.other.accountId,
        person: email.person,
        received: email.received,
        reference: email.reference,
        toSelf: email.toSelf,
        trust: email.trust,
        userId: email.userId,
        ...link,
    };
    const id = yield* (yield* DatabaseWriter).table(emailEntriesTable).insert(fields);
    const record: EmailEntriesDoc = { _creationTime: email.date, _id: id, ...fields };
    nearby.records.push(record);
    return record;
});

const pickedRate = (row: TransactionsDoc) =>
    row.exchangeRateType === "custom" || row.exchangeRateType === "official" || row.exchangeRateType === "eur_reference"
        ? row.exchangeRateType
        : null;

const emailEntryId = Effect.fn("EmailFiling.entryId")(function* emailEntryId(userId: string, messageKey: string) {
    return EMAIL_ENTRY_PREFIX + (yield* keyedLocalId(userId, `email:${messageKey}`));
});

const insertRow = Effect.fn("EmailFiling.insertRow")(function* insertRow(
    filing: Filing,
    entry: {
        accountId: string | null;
        date: number;
        details: string | null;
        income: boolean;
        key: string;
        money: Money;
        note: string;
    }
) {
    const { accountId, date, details, income, key, money, note } = entry;
    const localId = yield* emailEntryId(filing.userId, key);
    const recent = yield* (yield* DatabaseReader)
        .table(transactionsTable)
        .index("by_user_and_seq", (q) => q.eq("userId", filing.userId), "desc")
        .take(MEMORY_WINDOW);
    const remembered = categoryMemory(
        recent.filter((row) => filing.categories.some((category) => category.localId === row.categoryId))
    ).get(`${income ? "in" : "out"}:${fold(note)}`)?.categoryId;
    const category =
        filing.categories.find((candidate) => candidate.localId === remembered) ??
        filing.categories.find((candidate) => candidate.income === income && candidate.parentId === null) ??
        (yield* createCategory(filing, income));
    const written = yield* entryRow(
        filing.lookup,
        localId,
        {
            accountId,
            amount: money.amount,
            categoryId: category.localId,
            currency: money.currency,
            date: DateTime.toDate(DateTime.makeUnsafe(date)),
            details,
            income,
            note,
        },
        {
            calendar: zoneCalendar(filing.offsetAt),
            categoryName: category.name,
            currency: money.currency,
            now: DateTime.toDate(DateTime.makeUnsafe(filing.now)),
        }
    );
    const fields = {
        accountId: written.accountId,
        amount: written.amount,
        amountUsd: written.amountUsd,
        categoryId: written.categoryId,
        createdBy: null,
        currency: written.currency,
        customColor: written.customColor,
        date,
        day: written.day.getTime(),
        deletedAt: null,
        details: written.details,
        deviceId: EMAIL_DEVICE_ID,
        emoji: written.emoji,
        exchangeRate: written.exchangeRate,
        exchangeRateType: written.exchangeRateType,
        feeForId: null,
        feeRate: null,
        icon: written.icon,
        imageColor: written.imageColor,
        imageKey: null,
        income: written.income,
        installmentId: null,
        localId,
        month: written.month.getTime(),
        note: written.note,
        occurrencePeriod: null,
        onceRecurring: written.onceRecurring,
        paidVia: null,
        receipt: null,
        recurringAnchorDay: written.recurringAnchorDay,
        recurringCoefficient: written.recurringCoefficient,
        recurringEndDate: null,
        recurringType: written.recurringType,
        seq: nextSeq(filing),
        transferId: null,
        unreviewed: true,
        updatedAt: filing.now,
        userId: filing.userId,
    };
    const id = yield* (yield* DatabaseWriter).table(transactionsTable).insert(fields);
    filing.filed.written += 1;
    filing.filed.instants.push(date);
    filing.filed.entries.push({
        accountId: fields.accountId,
        amount: fields.amount,
        categoryId: fields.categoryId,
        currency: fields.currency,
        date,
        income,
        localId,
        note: fields.note,
        updatedAt: filing.now,
    });
    const row: TransactionsDoc = { _creationTime: filing.now, _id: id, ...fields };
    return row;
});

// A transfer the user, an assistant or an earlier email already logged. Each side answers to one email, so the second
// of two equal transfers is not swallowed by the first.
const transferClaim = (nearby: Nearby, email: Email) => {
    // A card pays a shop, and money for someone else is not a move either.
    if (email.kind === "out" && (!email.person || email.toSelf === false)) {
        return null;
    }
    const side = email.kind === "in" ? "in" : "out";
    const taken = new Set(
        nearby.records
            .filter((record) => (record.kind === "in" ? "in" : "out") === side)
            .map((record) => record.transferId)
    );
    const total = email.money === null ? null : totalOf(email.money, email.fee);
    const fits = (row: TransfersDoc) => {
        const lag = email.date - row.date;
        const [known, opposite] =
            side === "in" ? [row.toAccountId, row.fromAccountId] : [row.fromAccountId, row.toAccountId];
        if (email.other.accountId !== null && email.other.accountId !== opposite) {
            return false;
        }
        const lands = row.fromCurrency === row.toCurrency ? PAIR_NAMED_MS : EXCHANGE_LANDS_MS;
        const inTime =
            email.ownId === null
                ? Math.abs(lag) <= SAME_MOMENT_MS
                : known === email.ownId && lag >= -DAY_MS && lag <= (side === "in" ? lands : DAY_MS);
        if (!inTime || taken.has(row.localId) || (row.splitForId ?? null) !== null) {
            return false;
        }
        if (side === "in") {
            return email.money?.amount === row.toAmount && fitsCurrency(row.toCurrency, email.money.currency);
        }
        if (email.money === null) {
            return email.received?.amount === row.toAmount && email.received.currency === row.toCurrency;
        }
        return (
            fitsCurrency(row.fromCurrency, email.money.currency) &&
            (row.fromAmount === total || row.fromAmount === email.money.amount)
        );
    };
    const [closest] = nearby.transfers
        .filter(fits)
        .sort((left, right) => Math.abs(left.date - email.date) - Math.abs(right.date - email.date));
    return closest ?? null;
};

// The bank filer's linkTarget, for a source that knows the minute. When in doubt it files a second row: the user can
// see and delete a duplicate, never a purchase that is missing.
const linkTarget = (filing: Filing, nearby: Nearby, email: Email, money: Money) => {
    const taken = new Set(nearby.records.map((record) => record.localId));
    const lent = new Map<string, number>();
    for (const loan of nearby.transfers) {
        if (loan.splitForId != null) {
            lent.set(loan.splitForId, (lent.get(loan.splitForId) ?? 0) + loan.fromAmount);
        }
    }
    const decimals = decimalsFor(money.currency);
    const total = totalOf(money, email.fee);
    const paid = (row: TransactionsDoc) => roundMoney(row.amount + (lent.get(row.localId) ?? 0), decimals);
    const lag = (row: TransactionsDoc) => row.date - email.date;
    const named = (row: TransactionsDoc) => sameMerchant(row.note, email.name);
    const candidates = nearby.rows.filter(
        (row) =>
            row.income === (email.kind === "in") &&
            row.currency === money.currency &&
            row.deviceId !== EMAIL_DEVICE_ID &&
            !taken.has(row.localId) &&
            (row.feeForId ?? null) === null &&
            (row.transferId ?? null) === null &&
            (row.accountId == null || email.ownId === null || row.accountId === email.ownId)
    );
    const dayOnly = (row: TransactionsDoc) => {
        const offset = filing.offsetAt(row.date);
        const clock = wall(row.date, offset).toISOString().slice(11, 19);
        const sameDay = isoDay(row.date, offset) === isoDay(email.date, filing.offsetAt(email.date));
        return sameDay && (clock === "12:00:00" || clock === "00:00:00");
    };
    const same = (row: TransactionsDoc) => {
        if (paid(row) !== total && paid(row) !== money.amount) {
            return false;
        }
        const sameAccount = row.accountId != null && row.accountId === email.ownId;
        if (row.deviceId === BANK_DEVICE_ID) {
            return Math.abs(lag(row)) <= BANK_SPAN_MS && (sameAccount || named(row));
        }
        if (Math.abs(lag(row)) <= SAME_MOMENT_MS) {
            return true;
        }
        if (row.onceRecurring) {
            return Math.abs(lag(row)) <= SCHEDULED_SPAN_MS && (sameAccount || named(row));
        }
        // Still in review means a notification logged it, and those are never hours late.
        const typed = row.unreviewed !== true && named(row);
        return typed && (dayOnly(row) || (lag(row) > 0 && lag(row) <= TYPED_LATE_MS));
    };
    const byLikeness = (left: TransactionsDoc, right: TransactionsDoc) =>
        Number(named(right)) - Number(named(left)) || Math.abs(lag(left)) - Math.abs(lag(right));
    const [exact] = candidates.filter(same).sort(byLikeness);
    if (exact !== undefined) {
        return { repriced: false, row: exact };
    }
    const [repriced] = candidates
        .filter((row) => {
            const ratio = total / row.amount;
            return (
                row.onceRecurring &&
                named(row) &&
                Math.abs(lag(row)) <= SCHEDULED_SPAN_MS &&
                ratio >= SCHEDULED_PRICE_BAND.min &&
                ratio <= SCHEDULED_PRICE_BAND.max
            );
        })
        .sort(byLikeness);
    // Settling a schedule at a new price rewrites the user's row, which an unproven sender may not do.
    return repriced === undefined || email.trust === "unverified" ? null : { repriced: true, row: repriced };
};

const linkRow = Effect.fn("EmailFiling.linkRow")(function* linkRow(
    filing: Filing,
    nearby: Nearby,
    email: Email,
    target: { repriced: boolean; row: TransactionsDoc },
    amount: number
) {
    const { repriced, row } = target;
    const attach =
        email.trust === "verified" && (row.accountId ?? null) === null && email.ownId !== null
            ? { accountId: email.ownId }
            : {};
    const rateType = pickedRate(row);
    const priced = repriced
        ? yield* entryRow(
              filing.lookup,
              row.localId,
              {
                  amount,
                  categoryId: row.categoryId,
                  currency: row.currency,
                  date: DateTime.toDate(DateTime.makeUnsafe(email.date)),
                  details: row.details,
                  exchangeRate: rateType === "custom" ? row.exchangeRate : undefined,
                  exchangeRateType: rateType,
                  income: row.income,
                  note: row.note,
              },
              {
                  calendar: zoneCalendar(filing.offsetAt),
                  categoryName: null,
                  currency: email.money?.currency ?? "USD",
                  now: DateTime.toDate(DateTime.makeUnsafe(filing.now)),
              }
          )
        : null;
    const change = {
        ...attach,
        ...(priced !== null && {
            amount: priced.amount,
            amountUsd: priced.amountUsd,
            date: email.date,
            day: priced.day.getTime(),
            exchangeRate: priced.exchangeRate,
            exchangeRateType: priced.exchangeRateType,
            month: priced.month.getTime(),
        }),
    };
    if (Object.keys(change).length === 0) {
        return row;
    }
    // Two ticks, as in bank filing: a review confirmed on the stale row takes one and would drop the link.
    const next = { ...row, ...change, seq: nextSeq(filing), updatedAt: row.updatedAt + 2 };
    yield* (yield* DatabaseWriter)
        .table(transactionsTable)
        .patch(row._id, { ...change, seq: next.seq, updatedAt: next.updatedAt });
    filing.filed.written += 1;
    filing.filed.instants.push(row.date, next.date);
    nearby.rows = nearby.rows.map((known) => (known._id === row._id ? next : known));
    return next;
});

const rowMoney = (row: TransactionsDoc | null): Money | null =>
    row === null || row.currency === null ? null : { amount: row.amount, currency: row.currency };

interface Leg extends Half {
    record: EmailEntriesDoc | null;
    row: TransactionsDoc | null;
    side: "in" | "out";
}

// The email's own amount leaves the fee out, so it is what the other bank sees, unless the user changed the row.
const legMoney = (record: EmailEntriesDoc | null, row: TransactionsDoc | null) => {
    const stored = rowMoney(row);
    const own = record?.money ?? null;
    if (own === null || record === null || stored === null) {
        return own ?? stored;
    }
    return stored.amount === totalOf(own, record.fee) || stored.amount === own.amount ? own : stored;
};

const legFor = (record: EmailEntriesDoc | null, row: TransactionsDoc | null): Leg | null => {
    const received = record?.kind === "exchange" ? record.received : null;
    if (record?.kind === "exchange" && received === null) {
        return null;
    }
    return {
        accountId: row === null ? (record?.accountId ?? null) : (row.accountId ?? null),
        byTransfer: record?.person ?? null,
        date: record?.date ?? row?.date ?? 0,
        elsewhere: record?.elsewhere ?? false,
        money: legMoney(record, row),
        otherId: record?.otherId ?? null,
        received,
        record,
        reference: record?.reference ?? null,
        row,
        side: (row === null ? record?.kind === "in" : row.income) ? "in" : "out",
        toSelf: record?.toSelf ?? null,
    };
};

const legsNear = (nearby: Nearby) => {
    const records = new Map(
        nearby.records
            .filter((record) => record.kind !== "reversal" && record.transferId === undefined)
            .map((record) => [record.localId, record])
    );
    const logged = nearby.rows
        .filter(
            (row) =>
                (row.feeForId ?? null) === null &&
                (row.transferId ?? null) === null &&
                (row.installmentId ?? null) === null &&
                !row.onceRecurring
        )
        .map((row) => legFor(records.get(row.localId) ?? null, row));
    // An exchange that never said what it cost has no row, and one whose money already landed is taken.
    const unpriced = nearby.records
        .filter(
            (record) =>
                record.kind === "exchange" &&
                record.localId === null &&
                record.transferId === undefined &&
                record.askedAt !== undefined &&
                record.legId === undefined
        )
        .map((record) => legFor(record, null));
    return [...logged, ...unpriced].filter((leg) => leg !== null);
};

const bankRecordOf = Effect.fn("EmailFiling.bankRecord")(function* bankRecordOf(userId: string, localId: string) {
    return yield* (yield* DatabaseReader)
        .table(bankEntriesTable)
        .get("by_userId_and_localId", userId, localId)
        .pipe(orNull);
});

// Logged by a machine, still waiting for review and never shaped since. A bank link keeps correcting its own rows, so
// those are left to the user's confirmation.
const untouched = Effect.fn("EmailFiling.untouched")(function* untouched(
    userId: string,
    row: TransactionsDoc,
    record: EmailEntriesDoc | null
) {
    if (row.unreviewed !== true || (record !== null && record.stamp !== row.updatedAt)) {
        return false;
    }
    if ((yield* bankRecordOf(userId, row.localId)) !== null) {
        return false;
    }
    return !(yield* editedLocally(userId, row, { exhausted: false, reads: 0 }));
});

const settled = Effect.fn("EmailFiling.settled")(function* settled(userId: string, leg: Leg) {
    if (leg.record?.trust === "unverified") {
        return false;
    }
    return leg.row === null || (yield* untouched(userId, leg.row, leg.record));
});

const transferIdFor = (record: Pick<EmailEntriesDoc, "key" | "userId">) =>
    keyedLocalId(record.userId, `email-transfer:${record.key}`);

// The converted marker is what makes the push guard answer a phone that still holds the row live.
const retireRow = Effect.fn("EmailFiling.retireRow")(function* retireRow(
    filing: Filing,
    row: TransactionsDoc,
    transferId: string
) {
    const writer = yield* DatabaseWriter;
    const converted = yield* (yield* DatabaseReader)
        .table(convertedPaymentsTable)
        .get("by_userId_and_localId", filing.userId, row.localId)
        .pipe(orNull);
    yield* converted === null
        ? writer.table(convertedPaymentsTable).insert({ localId: row.localId, transferId, userId: filing.userId })
        : writer.table(convertedPaymentsTable).patch(converted._id, { transferId });
    if (row.deletedAt === null) {
        yield* writer.table(transactionsTable).patch(row._id, {
            deletedAt: filing.now,
            seq: nextSeq(filing),
            transferId,
            updatedAt: row.updatedAt + 2,
        });
        filing.filed.written += 1;
        filing.filed.instants.push(row.date);
    }
    filing.filed.entries = filing.filed.entries.filter((entry) => entry.localId !== row.localId);
});

const restoreRow = Effect.fn("EmailFiling.restoreRow")(function* restoreRow(
    filing: Filing,
    localId: string,
    transferId: string
) {
    const row = yield* rowOf(filing.userId, localId);
    // Parked under another transfer, or deleted by the user, it is not ours to bring back.
    if (row === null || row.deletedAt === null || row.transferId !== transferId) {
        return;
    }
    const writer = yield* DatabaseWriter;
    const reader = yield* DatabaseReader;
    const updatedAt = row.updatedAt + 2;
    yield* writer.table(transactionsTable).patch(row._id, {
        deletedAt: null,
        restoredAt: restoreStamp(row, filing.now),
        seq: nextSeq(filing),
        transferId: null,
        updatedAt,
    });
    filing.filed.written += 1;
    filing.filed.instants.push(row.date);
    const converted = yield* reader
        .table(convertedPaymentsTable)
        .get("by_userId_and_localId", filing.userId, localId)
        .pipe(orNull);
    if (converted !== null) {
        yield* writer.table(convertedPaymentsTable).delete(converted._id);
    }
    for (const record of yield* recordsOfRow(filing.userId, localId)) {
        yield* patchRecord(null, record, { stamp: updatedAt });
    }
});

interface Move {
    date: number;
    // Charged on top of a move that keeps its currency. Across currencies it already sits inside `from`.
    fee: number;
    from: Money & { accountId: string };
    note: string;
    records: readonly EmailEntriesDoc[];
    rows: readonly TransactionsDoc[];
    to: Money & { accountId: string };
    transferId: string;
}

const writeTransfer = Effect.fn("EmailFiling.writeTransfer")(function* writeTransfer(filing: Filing, move: Move) {
    const { date, fee, from, note, to, transferId } = move;
    const writer = yield* DatabaseWriter;
    const crossed = from.currency !== to.currency;
    const input = {
        date: DateTime.toDate(DateTime.makeUnsafe(date)),
        // The two real amounts decide the rate. A market rate is never offered or written in its place.
        exchangeRate: crossed ? to.amount / from.amount : 1,
        exchangeRateType: crossed ? "custom" : null,
        fees: fee > 0 ? { source: { amount: fee } } : {},
        fromAccountId: from.accountId,
        fromAmount: from.amount,
        fromCurrency: from.currency,
        note,
        toAccountId: to.accountId,
        toAmount: to.amount,
        toCurrency: to.currency,
    };
    const { feesUsd, fromAmountUsd, toAmountUsd } = yield* freezeTransfer(filing.lookup, input);
    const clock = {
        calendar: zoneCalendar(filing.offsetAt),
        now: DateTime.toDate(DateTime.makeUnsafe(filing.now)),
    };
    const legs = legColumns(input, fromAmountUsd, toAmountUsd, clock);
    for (const row of move.rows) {
        yield* retireRow(filing, row, transferId);
        const bank = yield* bankRecordOf(filing.userId, row.localId);
        if (bank !== null) {
            yield* writer
                .table(bankEntriesTable)
                .patch(bank._id, { pairedAt: filing.now, pairedDate: date, transferId });
        }
    }
    yield* writer.table(transfersTable).insert({
        ...legs,
        createdBy: null,
        date,
        dateCreated: filing.now,
        day: legs.day.getTime(),
        deletedAt: null,
        deviceId: EMAIL_DEVICE_ID,
        localId: transferId,
        month: legs.month.getTime(),
        seq: nextSeq(filing),
        updatedAt: filing.now,
        userId: filing.userId,
    });
    filing.filed.written += 1;
    if (fee > 0) {
        const columns = feeColumns(input, "source", { amount: fee }, feesUsd.get("source") ?? null, clock);
        yield* writer.table(transactionsTable).insert({
            ...columns,
            categoryId: null,
            createdBy: null,
            customColor: null,
            date,
            day: columns.day.getTime(),
            deletedAt: null,
            details: null,
            deviceId: EMAIL_DEVICE_ID,
            emoji: null,
            exchangeRate: null,
            exchangeRateType: null,
            icon: null,
            imageColor: null,
            imageKey: null,
            income: false,
            localId: yield* keyedLocalId(filing.userId, `email-transfer-fee:${transferId}`),
            month: columns.month.getTime(),
            onceRecurring: false,
            recurringAnchorDay: null,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: 0,
            seq: nextSeq(filing),
            transferId,
            uncleared: false,
            unreviewed: false,
            updatedAt: filing.now,
            userId: filing.userId,
        });
        filing.filed.written += 1;
    }
    filing.filed.instants.push(date);
    for (const record of move.records) {
        yield* patchRecord(null, record, { askedAt: undefined, legId: undefined, stamp: filing.now, transferId });
    }
    return transferId;
});

const feeText = Effect.fn("EmailFiling.feeText")(function* feeText(userId: string, fee: number, currency: string) {
    const language = (yield* stateOf(userId))?.language?.slice(0, 2) ?? "en";
    return `${FEE_WORD.get(language) ?? "Fee"}: ${fee.toFixed(decimalsFor(currency))} ${currency}`;
});

const joinText = (...parts: readonly string[]) => parts.filter((part) => part !== "").join(" · ");

// A transfer with no name of its own shows its two accounts, which says more than the category an unnamed entry took.
const titleOf = (filing: Filing, row: TransactionsDoc | null) =>
    row === null || filing.categories.some(({ localId, name }) => localId === row.categoryId && name === row.note)
        ? ""
        : row.note;

/** What left and what arrived, once both accounts are known. The fee stays inside `from` across currencies. */
const moveBetween = Effect.fn("EmailFiling.moveBetween")(function* moveBetween(
    record: EmailEntriesDoc,
    from: Money & { accountId: string },
    to: Money & { accountId: string },
    fee: number,
    note: string
) {
    const crossed = from.currency !== to.currency;
    const charged = crossed && fee > 0 ? yield* feeText(record.userId, fee, from.currency) : "";
    return {
        fee: crossed ? 0 : fee,
        from: crossed ? { ...from, amount: totalOf(from, fee) } : from,
        note: joinText(note, charged),
        to,
        transferId: yield* transferIdFor(record),
    };
});

const ask = Effect.fn("EmailFiling.ask")(function* ask(
    filing: Filing,
    nearby: Nearby,
    record: EmailEntriesDoc,
    leg: Leg | null
) {
    yield* patchRecord(nearby, record, {
        askedAt: record.askedAt ?? filing.now,
        ...(leg?.row != null && { legId: leg.row.localId }),
    });
});

type Settled = { kind: "held" } | { kind: "joined"; transferId: string } | { asks: boolean; kind: "alone" };

const alone = (asks: boolean): Settled => ({ asks, kind: "alone" });

const pairOf = (left: Leg, right: Leg) =>
    left.side === "out" ? { into: right, out: left } : { into: left, out: right };

const verdictOf = (left: Leg, right: Leg) => {
    if (left.side === right.side) {
        return null;
    }
    const { into, out } = pairOf(left, right);
    return sameMove(out, into);
};

const joinHalves = Effect.fn("EmailFiling.joinHalves")(function* joinHalves(
    filing: Filing,
    nearby: Nearby,
    own: Leg,
    match: Leg
) {
    const { into, out } = pairOf(own, match);
    const anchor = out.record ?? into.record;
    const free = anchor !== null && (yield* settled(filing.userId, own)) && (yield* settled(filing.userId, match));
    if (!free || into.row === null || into.money === null) {
        return null;
    }
    if (out.money !== null && out.accountId !== null && into.accountId !== null) {
        const move = yield* moveBetween(
            anchor,
            { ...out.money, accountId: out.accountId },
            { ...into.money, accountId: into.accountId },
            out.record?.fee ?? 0,
            titleOf(filing, out.row)
        );
        const transferId = yield* writeTransfer(filing, {
            ...move,
            date: out.date,
            records: [out.record, into.record].filter((record) => record !== null),
            rows: [out.row, into.row].filter((half) => half !== null),
        });
        return { kind: "joined", transferId } satisfies Settled;
    }
    if (out.record === null) {
        return null;
    }
    // The money landed, but what it cost or where it left from is still the user's to say. Until then it is neither
    // income nor a transfer with a made-up amount.
    yield* retireRow(filing, into.row, yield* transferIdFor(out.record));
    yield* ask(filing, nearby, out.record, into);
    if (into.record !== null) {
        yield* patchRecord(nearby, into.record, { askedAt: undefined, stamp: into.row.updatedAt + 2 });
    }
    return { kind: "held" } satisfies Settled;
});

/** The transfer one email proves by naming both accounts, or null when it does not. */
const joinNamed = Effect.fn("EmailFiling.joinNamed")(function* joinNamed(
    filing: Filing,
    placed: EmailEntriesDoc,
    row: TransactionsDoc
) {
    const { accountId, money, otherId } = placed;
    const landing = placed.kind === "exchange" ? placed.received : money;
    if (accountId === null || money === null || otherId === null || landing === null || row.accountId !== accountId) {
        return null;
    }
    // One amount cannot say what a different currency received, so that waits for the other bank's email.
    const other = filing.accounts.find((account) => account.localId === otherId);
    if (placed.kind !== "exchange" && other?.currency !== landing.currency) {
        return null;
    }
    if (placed.trust === "unverified" || !(yield* untouched(filing.userId, row, placed))) {
        return null;
    }
    const [fromId, toId] = placed.kind === "in" ? [otherId, accountId] : [accountId, otherId];
    const move = yield* moveBetween(
        placed,
        { ...money, accountId: fromId },
        { ...landing, accountId: toId },
        placed.fee,
        titleOf(filing, row)
    );
    const transferId = yield* writeTransfer(filing, { ...move, date: placed.date, records: [placed], rows: [row] });
    return { kind: "joined", transferId } satisfies Settled;
});

/** Looks for the other half of a move the email may be part of. Any doubt leaves the entry and a question. */
const settleMove = Effect.fn("EmailFiling.settleMove")(function* settleMove(
    filing: Filing,
    nearby: Nearby,
    placed: EmailEntriesDoc,
    row: TransactionsDoc | null,
    // The email itself proves the other account, so no second email is needed.
    named: boolean
) {
    const own = legFor(placed, row);
    const legs = legsNear(nearby).filter((leg) => leg.record?._id !== placed._id);
    const found = own === null ? [] : legs.filter((leg) => verdictOf(own, leg) !== null);
    if (own !== null && found.length > 0) {
        const joins = found.filter((leg) => verdictOf(own, leg) === "join");
        const [match] = joins;
        // Two equal halves on either side mean nobody can tell which belongs to which.
        const unique =
            match !== undefined && joins.length === 1 && !legs.some((leg) => verdictOf(match, leg) === "join");
        const joined = unique ? yield* joinHalves(filing, nearby, own, match) : null;
        if (joined !== null) {
            return joined;
        }
        const [only] = found;
        const { into, out } = found.length === 1 && only !== undefined ? pairOf(own, only) : { into: null, out: null };
        // One question per move, kept by the half that left.
        yield* out?.record == null ? ask(filing, nearby, placed, out) : ask(filing, nearby, out.record, into);
        return alone(true);
    }
    const joined = named && row !== null ? yield* joinNamed(filing, placed, row) : null;
    if (joined !== null) {
        return joined;
    }
    const hinted = placed.toSelf !== false && (placed.otherId !== null || placed.toSelf === true);
    if (placed.kind === "exchange" || hinted) {
        yield* ask(filing, nearby, placed, null);
        return alone(true);
    }
    return alone(false);
});

const reverseEntry = Effect.fn("EmailFiling.reverse")(function* reverseEntry(
    filing: Filing,
    nearby: Nearby,
    email: Email,
    money: Money
) {
    const reader = yield* DatabaseReader;
    const { reference } = email;
    const amounts = new Set([money.amount, totalOf(money, email.fee)]);
    const referenced =
        reference === null
            ? []
            : (yield* reader
                  .table(emailEntriesTable)
                  .index("by_userId_and_reference", (q) => q.eq("userId", filing.userId).eq("reference", reference))
                  .collect()).filter(
                  (record) =>
                      record.kind !== "reversal" &&
                      record.money?.currency === money.currency &&
                      (amounts.has(record.money.amount) || amounts.has(totalOf(record.money, record.fee))) &&
                      sameHolder(record, email) &&
                      email.date - record.date >= -SAME_MOMENT_MS &&
                      email.date - record.date <= REFERENCED_REVERSAL_MS
              );
    const [named] = referenced;
    if (named !== undefined && referenced.length > 1) {
        return skipped("ambiguous");
    }
    if (named?.transferId !== undefined) {
        return yield* undoTransfer(filing, named, named.transferId);
    }
    const records = new Map(nearby.records.map((record) => [record.localId, record]));
    const matches =
        named?.localId == null
            ? nearby.rows.filter((row) => {
                  const known = records.get(row.localId)?.reference ?? null;
                  const age = email.date - row.date;
                  return (
                      !row.income &&
                      row.currency === money.currency &&
                      amounts.has(row.amount) &&
                      age >= -SAME_MOMENT_MS &&
                      age <= REVERSAL_SPAN_MS &&
                      (known === null || reference === null) &&
                      (row.feeForId ?? null) === null &&
                      (row.transferId ?? null) === null &&
                      (row.accountId == null || email.ownId === null || row.accountId === email.ownId) &&
                      (email.name === "" || sameMerchant(row.note, email.name))
                  );
              })
            : [yield* rowOf(filing.userId, named.localId)].filter((row) => row !== null && row.deletedAt === null);
    const [row] = matches;
    if (row == null) {
        return skipped("noMatch");
    }
    if (matches.length > 1) {
        return skipped("ambiguous");
    }
    const [record] = yield* recordsOfRow(filing.userId, row.localId);
    if (record?.trust === "unverified" || !(yield* untouched(filing.userId, row, record ?? null))) {
        return skipped("edited");
    }
    yield* (yield* DatabaseWriter).table(transactionsTable).patch(row._id, {
        deletedAt: filing.now,
        seq: nextSeq(filing),
        updatedAt: row.updatedAt + 2,
    });
    filing.filed.written += 1;
    filing.filed.instants.push(row.date);
    if (record !== undefined) {
        yield* patchRecord(null, record, { askedAt: undefined });
    }
    return { kind: "undone" as const };
});

// Only a transfer one email made alone. When a second bank confirmed the arrival, the money did move.
const undoTransfer = Effect.fn("EmailFiling.undoTransfer")(function* undoTransfer(
    filing: Filing,
    record: EmailEntriesDoc,
    transferId: string
) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const kept = { kind: "skipped" as const, reason: "edited" as const };
    const sharing = yield* reader
        .table(emailEntriesTable)
        .index("by_userId_and_transferId", (q) => q.eq("userId", filing.userId).eq("transferId", transferId))
        .collect();
    const transfer = yield* reader
        .table(transfersTable)
        .get("by_user_and_localId", filing.userId, transferId)
        .pipe(orNull);
    if (
        sharing.length !== 1 ||
        record.origin !== "filed" ||
        transfer === null ||
        transfer.deletedAt !== null ||
        transfer.updatedAt !== record.stamp
    ) {
        return kept;
    }
    yield* writer.table(transfersTable).patch(transfer._id, {
        deletedAt: filing.now,
        seq: nextSeq(filing),
        updatedAt: transfer.updatedAt + 2,
    });
    filing.filed.written += 1;
    filing.filed.instants.push(transfer.date);
    const fee = yield* rowOf(filing.userId, yield* keyedLocalId(filing.userId, `email-transfer-fee:${transferId}`));
    if (fee !== null && fee.deletedAt === null) {
        yield* writer.table(transactionsTable).patch(fee._id, {
            deletedAt: filing.now,
            seq: nextSeq(filing),
            updatedAt: fee.updatedAt + 2,
        });
        filing.filed.written += 1;
        filing.filed.instants.push(fee.date);
    }
    return { kind: "undone" as const };
});

const linkedDigitsOf = Effect.fn("EmailFiling.linkedDigits")(function* linkedDigitsOf(userId: string) {
    const links = yield* (yield* DatabaseReader)
        .table(bankAccountsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .collect();
    const digits = new Map<string, string[]>();
    for (const { filesInto, lapsedAt, last4 } of links) {
        // A lapsed account is kept only so that linking it again repeats no charge.
        if (filesInto != null && last4 !== null && lapsedAt === undefined) {
            digits.set(filesInto, [...(digits.get(filesInto) ?? []), last4]);
        }
    }
    return digits;
});

interface FileArgs {
    bank: string;
    messageKey: string;
    read: EmailRead;
    sentAt: number;
    trust: "unverified" | "verified";
    userId: string;
}

const emailOf = Effect.fn("EmailFiling.email")(function* emailOf(filing: Filing, args: FileArgs, kind: Email["kind"]) {
    const { bank, messageKey, read, sentAt, trust, userId } = args;
    const money = moneyOf(read.money);
    const received = kind === "exchange" ? moneyOf(read.received) : null;
    const digits = yield* linkedDigitsOf(userId);
    const blank = { bank: null, digits: null };
    // A reversal may name the refunded account on either side.
    const [own, other] =
        kind === "in" || (read.kind === "reversal" && read.from === null) ? [read.to, read.from] : [read.from, read.to];
    // The email comes from the bank that holds the user's own side.
    const mine = matchEmailAccount(
        { bank: own?.bank ?? bank, digits: own?.digits ?? null },
        money?.currency ?? null,
        filing.accounts,
        digits
    );
    const theirs = matchEmailAccount(
        other ?? blank,
        (kind === "exchange" ? received : money)?.currency ?? null,
        filing.accounts.filter((account) => account.localId !== mine.accountId),
        digits
    );
    const email: Email = {
        ...momentOf(read, bank, sentAt, filing.now, filing.offsetAt),
        ...namesOf(read),
        bank: (own?.bank ?? bank).trim(),
        fee: feeOf(read.fee, money),
        key: messageKey,
        kind,
        money,
        other: theirs,
        ownId: mine.accountId,
        person: read.channel !== "card",
        received,
        reference: referenceOf(read.reference),
        toSelf: read.toSelf,
        trust,
        userId,
    };
    return email;
});

const detailsOf = Effect.fn("EmailFiling.details")(function* detailsOf(email: Email) {
    const fee =
        email.fee > 0 && email.money !== null ? yield* feeText(email.userId, email.fee, email.money.currency) : "";
    const text = joinText(email.concept, fee);
    return text === "" ? null : text;
});

const fileMovement = Effect.fn("EmailFiling.movement")(function* fileMovement(
    filing: Filing,
    nearby: Nearby,
    email: Email
) {
    const named = email.kind === "exchange" ? email.other.sure || email.toSelf === true : email.other.sure;
    const proven = named && email.toSelf !== false;
    const claimed = transferClaim(nearby, email);
    if (claimed !== null) {
        yield* writeRecord(nearby, email, {
            localId: null,
            origin: "linked",
            stamp: claimed.updatedAt,
            transferId: claimed.localId,
        });
        return { entryId: null, kind: "linked" as const, transferId: claimed.localId };
    }
    if (email.money === null) {
        const record = yield* writeRecord(nearby, email, { localId: null, origin: "filed" });
        yield* settleMove(filing, nearby, record, null, false);
        return { kind: "held" as const };
    }
    const amount = totalOf(email.money, email.fee);
    const found = linkTarget(filing, nearby, email, email.money);
    // A notification shows the amount alone, so the bank's own email adds the fee to a row nobody has changed.
    const feeMissing =
        found !== null &&
        email.fee > 0 &&
        email.trust === "verified" &&
        found.row.amount === email.money.amount &&
        (yield* untouched(filing.userId, found.row, null));
    const target = found !== null && feeMissing ? { ...found, repriced: true } : found;
    const row =
        target === null
            ? yield* insertRow(filing, {
                  accountId: email.ownId,
                  date: email.date,
                  details: yield* detailsOf(email),
                  income: email.kind === "in",
                  key: email.key,
                  money: { amount, currency: email.money.currency },
                  note: email.name,
              })
            : yield* linkRow(filing, nearby, email, target, amount);
    if (target === null) {
        nearby.rows.push(row);
    }
    const record = yield* writeRecord(
        nearby,
        email,
        { localId: row.localId, origin: target === null ? "filed" : "linked", stamp: row.updatedAt },
        row.accountId ?? null
    );
    const settledMove = yield* settleMove(filing, nearby, record, row, proven);
    if (settledMove.kind !== "alone") {
        return settledMove;
    }
    return target === null
        ? { asks: settledMove.asks, entryId: row.localId, kind: "filed" as const }
        : { entryId: row.localId, kind: "linked" as const, transferId: null };
});

const fileEmailRead = FunctionImpl.make(
    spec,
    "fileEmailRead",
    Effect.fn("EmailFiling.fileEmailRead")(function* fileEmailRead(args) {
        const { messageKey, read, trust, userId } = args;
        const done = { kind: "done" as const };
        if (read.kind === "declined") {
            return skipped("declined");
        }
        if (read.kind === "other") {
            return skipped("notMovement");
        }
        const deleting = yield* refuseWhileDeleting(userId).pipe(
            Effect.as(false),
            Effect.catchTags({ AccountDeleting: () => Effect.succeed(true) })
        );
        if (deleting) {
            return skipped("deleting");
        }
        const reader = yield* DatabaseReader;
        const known = yield* reader.table(emailEntriesTable).get("by_userId", userId, messageKey).pipe(orNull);
        // The keyed row outlives its record, so an email kept after the records were cleared still files once.
        const filedRow = yield* rowOf(userId, yield* emailEntryId(userId, messageKey));
        if (known !== null || filedRow !== null) {
            return done;
        }
        const { counter, filing } = yield* openFiling(userId);
        // No synced ledger means no categories or accounts to file into; the caller can send it again later.
        if (filing.categories.length === 0) {
            return skipped("noLedger");
        }
        const kind = read.kind === "reversal" ? "out" : read.kind;
        const email = yield* emailOf(filing, args, kind);
        if (email.money === null && (kind !== "exchange" || email.received === null)) {
            return skipped("noAmount");
        }
        const nearby = yield* nearbyOf(userId, email.date);
        if (read.kind === "reversal") {
            if (trust === "unverified") {
                return skipped("unverified");
            }
            const repeated = nearby.records.some(
                (record) =>
                    record.kind === "reversal" &&
                    record.money?.amount === email.money?.amount &&
                    record.money?.currency === email.money?.currency &&
                    (record.reference !== null && email.reference !== null
                        ? record.reference === email.reference
                        : record.localTime === email.localTime &&
                          (email.localTime !== null || record.date === email.date))
            );
            if (repeated || email.money === null) {
                return done;
            }
            const outcome = yield* reverseEntry(filing, nearby, email, email.money);
            if (outcome.kind === "undone") {
                const record = yield* writeRecord(nearby, email, { localId: null, origin: "linked" });
                yield* patchRecord(nearby, record, { kind: "reversal" });
                yield* finishFiling(filing, counter);
            }
            return outcome;
        }
        const repeat = repeatOf(nearby, email);
        if (repeat !== null) {
            // A copy forwarded by hand loses the bank's signature. When the signed one follows, it may do what the
            // first could not, on the same entry.
            if (repeat.trust === "unverified" && trust === "verified" && repeat.transferId === undefined) {
                const record = yield* patchRecord(nearby, repeat, { trust });
                const row = nearby.rows.find((candidate) => candidate.localId === record.localId) ?? null;
                const open = record.kind === "exchange" || row !== null;
                if (open) {
                    yield* settleMove(
                        filing,
                        nearby,
                        record,
                        row,
                        (email.other.sure || (kind === "exchange" && email.toSelf === true)) && email.toSelf !== false
                    );
                    yield* finishFiling(filing, counter);
                }
            }
            return done;
        }
        const outcome = yield* fileMovement(filing, nearby, email);
        yield* finishFiling(filing, counter);
        return outcome;
    }, Effect.orDie)
);

const moveQuestions = FunctionImpl.make(
    spec,
    "moveQuestions",
    Effect.fn("EmailFiling.moveQuestions")(function* moveQuestions() {
        const userId = yield* optionalUserId(yield* QueryCtx);
        if (userId === null) {
            return [];
        }
        const open = yield* (yield* DatabaseReader)
            .table(emailEntriesTable)
            .index("by_userId_and_askedAt", (q) => q.eq("userId", userId).gt("askedAt", 0), "desc")
            .take(QUESTIONS);
        const questions = yield* Effect.all(
            open.map((record) =>
                Effect.gen(function* question() {
                    const row = record.localId === null ? null : yield* rowOf(userId, record.localId);
                    if (record.localId !== null && (row === null || row.deletedAt !== null)) {
                        return null;
                    }
                    const paired = record.legId === undefined ? null : yield* rowOf(userId, record.legId);
                    // Deleted by the user, not parked by us.
                    const gone = paired !== null && paired.deletedAt !== null && paired.transferId == null;
                    const leg = gone ? null : paired;
                    const own = {
                        accountId: row === null ? record.accountId : (row.accountId ?? null),
                        amount: rowMoney(row)?.amount ?? null,
                        currency: rowMoney(row)?.currency ?? null,
                    };
                    const landed = record.received ?? rowMoney(leg);
                    const other = {
                        accountId: leg?.accountId ?? record.otherId,
                        amount: landed?.amount ?? null,
                        currency: landed?.currency ?? null,
                    };
                    return {
                        arrived: record.kind === "in" || leg !== null,
                        bank: record.bank,
                        date: record.date,
                        entryId: record.localId,
                        from: record.kind === "in" ? other : own,
                        id: record._id,
                        incoming: record.kind === "in",
                        to: record.kind === "in" ? own : other,
                    };
                })
            ),
            { concurrency: "unbounded" }
        );
        return questions.filter((question) => question !== null);
    }, Effect.orDie)
);

const sources = FunctionImpl.make(
    spec,
    "sources",
    Effect.fn("EmailFiling.sources")(function* sources() {
        const userId = yield* optionalUserId(yield* QueryCtx);
        if (userId === null) {
            return [];
        }
        const recent = yield* (yield* DatabaseReader)
            .table(emailEntriesTable)
            .index("by_userId_and_date", (q) => q.eq("userId", userId), "desc")
            .take(SOURCES);
        return recent.map((record) => ({
            bank: record.bank,
            card: !record.person,
            date: record.date,
            entryId: record.localId,
            fee: record.fee,
            id: record._id,
            reference: record.reference,
            transferId: record.transferId ?? null,
            trust: record.trust,
        }));
    }, Effect.orDie)
);

const typedMoney = (amount: number | undefined, currency: string): Money | null => {
    const rounded = amount === undefined || !Number.isFinite(amount) ? 0 : roundMoney(amount, decimalsFor(currency));
    return rounded > 0 && rounded <= MAX_AMOUNT ? { amount: rounded, currency } : null;
};

const usableAccount = (filing: Filing, id: string) =>
    filing.accounts.find(
        (account) =>
            account.localId === id &&
            account.deletedAt === null &&
            (account.archivedAt ?? null) === null &&
            !isPerson(account)
    ) ?? null;

const answered = (kind: "attached" | "changed" | "currency" | "done" | "needsAccount" | "needsAmount") => ({ kind });

// The half the other bank already told us about, so confirming a move does not leave its income behind.
const landedLeg = Effect.fn("EmailFiling.landedLeg")(function* landedLeg(
    userId: string,
    record: EmailEntriesDoc,
    otherId: string,
    amount: Money | null
) {
    if (record.legId !== undefined) {
        const leg = yield* rowOf(userId, record.legId);
        const fits = leg !== null && (leg.accountId == null || leg.accountId === otherId);
        // Parked by us, or still live. One the user deleted is gone for good.
        if (fits && (leg.deletedAt === null || leg.transferId != null)) {
            return leg;
        }
    }
    if (amount === null) {
        return null;
    }
    const nearby = yield* nearbyOf(userId, record.date);
    const income = record.kind !== "in";
    const span = record.kind === "exchange" ? EXCHANGE_LANDS_MS : PAIR_NAMED_MS;
    const [closest] = nearby.rows
        .filter(
            (row) =>
                row.income === income &&
                row.accountId === otherId &&
                row.amount === amount.amount &&
                row.currency === amount.currency &&
                (row.transferId ?? null) === null &&
                (row.feeForId ?? null) === null &&
                !row.onceRecurring &&
                Math.abs(row.date - record.date) <= span
        )
        .sort((left, right) => Math.abs(left.date - record.date) - Math.abs(right.date - record.date));
    return closest ?? null;
});

const answerAsMove = Effect.fn("EmailFiling.answerAsMove")(function* answerAsMove(
    filing: Filing,
    record: EmailEntriesDoc,
    row: TransactionsDoc | null,
    answer: { amount?: number | undefined; fromAccountId: string; toAccountId: string }
) {
    const from = usableAccount(filing, answer.fromAccountId);
    const to = usableAccount(filing, answer.toAccountId);
    if (from === null || to === null || from.localId === to.localId) {
        return answered("changed");
    }
    const incoming = record.kind === "in";
    const [own, other] = incoming ? [to, from] : [from, to];
    // An amount the user changed on the entry is theirs, and it already says everything that left.
    const asRead =
        record.money !== null && row !== null && row.amount === totalOf(record.money, record.fee) ? record.money : null;
    const ownKnown = asRead ?? rowMoney(row);
    const expected = record.received ?? (ownKnown?.currency === other.currency ? ownKnown : null);
    const leg = yield* landedLeg(filing.userId, record, other.localId, expected);
    const otherKnown = record.received ?? rowMoney(leg) ?? expected;
    const ownMoney = ownKnown ?? typedMoney(answer.amount, own.currency);
    const otherMoney = otherKnown ?? typedMoney(answer.amount, other.currency);
    if (ownMoney === null || otherMoney === null) {
        return answered("needsAmount");
    }
    if (!fitsCurrency(own.currency, ownMoney.currency) || !fitsCurrency(other.currency, otherMoney.currency)) {
        return answered("currency");
    }
    const rows = [row, leg].filter((half) => half !== null);
    for (const half of rows) {
        if (half.deletedAt === null && (yield* editedLocally(filing.userId, half, { exhausted: false, reads: 0 }))) {
            return answered("attached");
        }
    }
    const ownSide = { ...ownMoney, accountId: own.localId };
    const otherSide = { ...otherMoney, accountId: other.localId };
    const move = yield* moveBetween(
        record,
        incoming ? otherSide : ownSide,
        incoming ? ownSide : otherSide,
        asRead === null || incoming ? 0 : record.fee,
        titleOf(filing, row)
    );
    const legRecords = leg === null ? [] : yield* recordsOfRow(filing.userId, leg.localId);
    yield* writeTransfer(filing, { ...move, date: row?.date ?? record.date, records: [record, ...legRecords], rows });
    return answered("done");
});

const answerAsPayment = Effect.fn("EmailFiling.answerAsPayment")(function* answerAsPayment(
    filing: Filing,
    record: EmailEntriesDoc,
    row: TransactionsDoc | null,
    answer: { accountId?: string | undefined; amount?: number | undefined }
) {
    let link = {};
    if (row === null) {
        const accountId = answer.accountId ?? record.accountId;
        const account = accountId === null ? null : usableAccount(filing, accountId);
        if (account === null) {
            return answered("needsAccount");
        }
        const money = typedMoney(answer.amount, account.currency);
        if (money === null) {
            return answered("needsAmount");
        }
        const filed = yield* insertRow(filing, {
            accountId: account.localId,
            date: record.date,
            details: null,
            income: false,
            key: record.key,
            money,
            note: "",
        });
        link = { accountId: account.localId, localId: filed.localId, stamp: filed.updatedAt };
    }
    // The money that landed was not this one's, so it counts as income again.
    if (record.legId !== undefined) {
        yield* restoreRow(filing, record.legId, yield* transferIdFor(record));
    }
    yield* patchRecord(null, record, { ...link, askedAt: undefined, legId: undefined });
    return answered("done");
});

const answerMove = FunctionImpl.make(
    spec,
    "answerMove",
    Effect.fn("EmailFiling.answerMove")(
        function* answerMove({ answer, id }) {
            const userId = yield* requireUserId(yield* MutationCtx);
            yield* refuseWhileDeleting(userId);
            const record = yield* (yield* DatabaseReader)
                .table(emailEntriesTable)
                .get(id)
                .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
            if (record === null || record.userId !== userId || record.askedAt === undefined) {
                return answered("changed");
            }
            const row = record.localId === null ? null : yield* rowOf(userId, record.localId);
            if (record.localId !== null && (row === null || row.deletedAt !== null)) {
                return answered("changed");
            }
            const { counter, filing } = yield* openFiling(userId);
            const result = yield* answer.kind === "move"
                ? answerAsMove(filing, record, row, answer)
                : answerAsPayment(filing, record, row, answer);
            yield* finishFiling(filing, counter);
            return result;
        },
        Effect.catchTags({ AccountDeleting: dieAsConvexError, Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(fileEmailRead),
    Layer.provide(moveQuestions),
    Layer.provide(sources),
    Layer.provide(answerMove),
    GroupImpl.finalize
);
