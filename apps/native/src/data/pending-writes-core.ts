import { isPerson } from "@outlayr/money/account-kind";
import { EMAIL_ENTRY_PREFIX } from "@outlayr/money/contract";
import { decimalsFor } from "@outlayr/money/currency";
import { loanStanding } from "@outlayr/money/loan";
import { occurrenceId, occurrenceSlot } from "@outlayr/money/occurrence";
import { anchorDayOf, RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, between, desc, eq, gt, inArray, isNotNull, isNull, like, or, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { categories, occurrenceSlotSql, transactions } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { autologExpenseCount, countsAsAutolog, monthUsage } from "@/domain/autolog-cap";
import { isUnnamed } from "@/domain/bank-email-review";
import type { AutologAccess, NotificationDebt, PendingWriteLedgerEntry as LedgerEntry } from "@/domain/meta-values";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { firstLocale } from "@/i18n/device-language";
import type { NotificationReader, NotificationReads } from "@/lib/notification-read";
import { autologSourceOf, WALLET_DEDUPE_WINDOW_MS } from "@/lib/queue-file";
import type { ClaimedWrites, PendingWrite } from "@/lib/queue-file";

import { accountsRepo, getAccountById } from "./accounts-core";
import type { Account } from "./accounts-core";
import { Meta } from "./app-meta-core";
import {
    countAutologEntry,
    holdAutologWrite,
    readAutologAccess,
    readAutologUsage,
    readAutologWaiting,
    writeAutologWaiting,
} from "./autolog-cap-core";
import type { SpendDb } from "./budget-spent";
import { tombstone } from "./deletion-plan";
import { queueEnrichment } from "./enrichment-queue-core";
import { captureEntrySaved, usualCardFee } from "./entry-filed-core";
import { capturedAt, isErasedCapture } from "./erased-traces";
import { inboundEntryId } from "./inbound-entry-id";
import { readPlans } from "./installments-core";
import { ledgerZoneOf } from "./ledger-zone";
import { readLoan, recordLoanPaymentInTransaction } from "./loans-core";
import {
    alreadyApplied,
    AMOUNT_EPSILON,
    canPayLoan,
    decidePendingWrite,
    LOAN_PREFIX,
    matchInstallmentPlan,
    readDebt,
    readNotification,
    reversedMatch,
    settleWindow,
} from "./pending-write-decision";
import type {
    AutopayInstallment,
    FiledRow,
    PendingWriteDecision,
    PendingWriteFacts,
    SettledOccurrence,
} from "./pending-write-decision";
import { backfillInTransaction } from "./recurrence-backfill";
import { readRemoteEnrichment } from "./settings-core";
import { transactionsRepo } from "./transactions-core";
import { savedTransfer } from "./transfers-core";
import { rememberCard, rememberNotification, rememberRepriced, rememberWalletEntry } from "./wallet-state-core";

const PendingWritesOperation = Schema.Literals(["read", "write", "account", "claim", "release"]);

class PendingWritesError extends Schema.TaggedError<PendingWritesError>()("PendingWritesError", {
    cause: Schema.Defect(),
    operation: PendingWritesOperation,
}) {
    override get message(): string {
        return `Pending writes ${this.operation} failed`;
    }
}

const attempt = <A>(operation: typeof PendingWritesOperation.Type, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new PendingWritesError({ cause, operation }), try: run });

const listActive = (db: Database) =>
    accountsRepo
        .listActive(db)
        .pipe(Effect.mapError((cause) => new PendingWritesError({ cause, operation: "account" })));

const attemptSync = <A>(operation: typeof PendingWritesOperation.Type, run: () => A) =>
    Effect.try({ catch: (cause) => new PendingWritesError({ cause, operation }), try: run });

export const filedNote = sql<string>`lower(${transactions.note})`;

const LEDGER_LIMIT = 100;
const LEDGER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Half the ledger, so a filed chunk's ids outlive the next chunk and a crash replays only what it still knows.
const SETTLE_CHUNK = LEDGER_LIMIT / 2;

export const appliedWriteIds = Effect.fn("PendingWrites.appliedWriteIds")(function* appliedWriteIds(
    db: SpendDb,
    since: number
) {
    const ledger = yield* readLedger(db);
    return ledger.filter((entry) => entry.at >= since).map((entry) => entry.id);
});

export const writeIdsByTransaction = Effect.fn("PendingWrites.writeIdsByTransaction")(function* writeIdsByTransaction(
    db: SpendDb
) {
    const ledger = yield* readLedger(db);
    return new Map(
        ledger.filter((entry) => !entry.txId.startsWith(LOAN_PREFIX)).map((entry) => [entry.txId, entry.id])
    );
});

const readLedger = (db: SpendDb) => Meta.get(db, "pendingWriteLedger");

// Replaces, not appends: `alreadyApplied` answers with the FIRST entry, so a stale one would keep re-checking a
// deleted transaction and re-writing it on every replay.
function remember(ledger: readonly LedgerEntry[], entry: LedgerEntry, at: number): LedgerEntry[] {
    return [...ledger.filter((kept) => kept.id !== entry.id), entry]
        .filter((kept) => at - kept.at <= LEDGER_RETENTION_MS)
        .slice(-LEDGER_LIMIT);
}

// The pushes a drain would still write: a replayed claim, a repeat of a logged purchase, or a second copy of one in
// the same batch would only be skipped.
export const unloggedPushes = Effect.fn("PendingWrites.unloggedPushes")(function* unloggedPushes(
    db: Database,
    jobs: readonly PendingWrite[]
) {
    const ledger = yield* readLedger(db);
    const kept: PendingWrite[] = [];
    for (const job of jobs) {
        const key = job.dedupeKey?.trim();
        const copy = kept.some(
            (other) =>
                key && other.dedupeKey?.trim() === key && Math.abs(other.date - job.date) <= WALLET_DEDUPE_WINDOW_MS
        );
        if (!(copy || alreadyApplied(ledger, job))) {
            kept.push(job);
        }
    }
    return kept;
});

// A tombstone must not block: re-running the automation after deleting a duplicate has to put the charge back.
const stillOnLedger = Effect.fn("PendingWrites.stillOnLedger")(function* stillOnLedger(db: Database, txId: string) {
    const rows = yield* attempt("read", () =>
        db
            .select({ id: transactions.id })
            .from(transactions)
            .where(and(eq(transactions.id, txId), isNull(transactions.deletedAt)))
            .limit(1)
    );
    return rows[0] != null;
});

// Another device filed this inbox row under the same id and sync brought it here, deleted or not.
const filedElsewhere = Effect.fn("PendingWrites.filedElsewhere")(function* filedElsewhere(
    db: Database,
    write: PendingWrite
) {
    const txId = inboundEntryId(write.id);
    if (txId === null) {
        return false;
    }
    const rows = yield* attempt("read", () =>
        db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, txId)).limit(1)
    );
    return rows[0] != null;
});

export const pendingWriteTxId = Effect.fn("PendingWrites.pendingWriteTxId")(function* pendingWriteTxId(
    db: Database,
    id: string
) {
    const ledger = yield* readLedger(db);
    const entry = ledger.find((kept) => kept.id === id);
    return entry && !entry.txId.startsWith(LOAN_PREFIX) && (yield* stillOnLedger(db, entry.txId)) ? entry.txId : null;
});

interface DrainResult {
    applied: number;
    autologged: number;
}

const NOTHING_DRAINED: DrainResult = { applied: 0, autologged: 0 };

const dismissed = new Set<string>();
const dismissedPurchases = new Map<string, Set<number>>();
const filedFresh = new Map<string, { date: number; key: string | undefined }>();

function rememberDismissedPurchase(key: string, date: number): void {
    const dates = dismissedPurchases.get(key);
    if (dates) {
        dates.add(date);
    } else {
        dismissedPurchases.set(key, new Set([date]));
    }
}

export function dismissPendingWrite(id: string): { date: number; key: string } | null {
    dismissed.add(id);
    const filed = filedFresh.get(id);
    if (!filed?.key) {
        return null;
    }
    rememberDismissedPurchase(filed.key, filed.date);
    return { date: filed.date, key: filed.key };
}

/** True once a dismissal names the write, so a claim can record the purchase that dismissal still lacks. */
export function isDismissedWrite(id: string): boolean {
    return dismissed.has(id);
}

/** Restores a persisted purchase dismissal, so its settlement is not filed after a relaunch. */
export function restoreDismissedPurchase(key: string, date: number): void {
    rememberDismissedPurchase(key, date);
}

export function filedThisSession(id: string): boolean {
    return filedFresh.has(id);
}

type Batch = Pick<PendingWriteFacts, "access" | "captured" | "ledger" | "usage"> & {
    repayment: NotificationDebt | null;
};

const filedRows = Effect.fn("PendingWrites.filedRows")(function* filedRows(
    db: Database,
    ledger: Batch["ledger"],
    write: PendingWrite
) {
    const ids = [...new Set(ledger.map((entry) => entry.txId))];
    const found = yield* attempt("read", () =>
        db
            .select({
                accountId: transactions.accountId,
                amount: transactions.amount,
                categoryName: categories.name,
                currency: transactions.currency,
                date: transactions.date,
                id: transactions.id,
                income: transactions.income,
                note: transactions.note,
                recurringType: transactions.recurringType,
                unreviewed: transactions.unreviewed,
            })
            .from(transactions)
            .leftJoin(categories, eq(categories.id, transactions.categoryId))
            .where(
                and(
                    isNull(transactions.deletedAt),
                    or(
                        inArray(transactions.id, ids),
                        and(
                            like(transactions.id, `${EMAIL_ENTRY_PREFIX}%`),
                            isNull(transactions.feeForId),
                            isNull(transactions.transferId),
                            between(
                                transactions.date,
                                new Date(write.date - WALLET_DEDUPE_WINDOW_MS),
                                new Date(write.date + WALLET_DEDUPE_WINDOW_MS)
                            )
                        )
                    )
                )
            )
    );
    // A category standing in for a name the email never gave would read as another merchant.
    const rows: FiledRow[] = found.map(({ categoryName, ...row }) =>
        row.id.startsWith(EMAIL_ENTRY_PREFIX) && isUnnamed({ categoryName, note: row.note })
            ? { ...row, note: "" }
            : row
    );
    for (const id of ids) {
        if (!id.startsWith(LOAN_PREFIX)) {
            continue;
        }
        const payment = yield* attemptSync("read", () => savedTransfer(db, id.slice(LOAN_PREFIX.length)));
        if (payment) {
            rows.push({
                accountId: payment.fromAccountId,
                amount: payment.sent,
                currency: payment.fromCurrency,
                date: payment.date,
                id,
                income: false,
                note: payment.note,
                recurringType: RECURRING_TYPE.none,
                // Never a reversal target: a cancelled debit leaves the payment for the user to unlink.
                unreviewed: false,
            });
        }
    }
    return rows;
});

const openSubscriptions = (db: Database, write: PendingWrite) => {
    const { hi, lo } = settleWindow(write.date);
    return attempt("read", () =>
        db
            .select({
                accountId: transactions.accountId,
                amount: transactions.amount,
                currency: transactions.currency,
                date: transactions.date,
                id: transactions.id,
                note: transactions.note,
                recurringAnchorDay: transactions.recurringAnchorDay,
                recurringCoefficient: transactions.recurringCoefficient,
                recurringEndDate: transactions.recurringEndDate,
                recurringType: transactions.recurringType,
            })
            .from(transactions)
            .where(
                and(
                    eq(transactions.onceRecurring, true),
                    isNull(transactions.deletedAt),
                    isNull(transactions.feeForId),
                    eq(transactions.income, write.income),
                    or(
                        between(transactions.date, new Date(lo), new Date(hi)),
                        gt(transactions.recurringType, RECURRING_TYPE.none)
                    )
                )
            )
    );
};

const openLoans = Effect.fn("PendingWrites.openLoans")(function* openLoans(
    db: Database,
    accounts: readonly Account[],
    write: PendingWrite,
    now: Date
) {
    const loans: AutopayInstallment[] = [];
    if (!canPayLoan(write)) {
        return loans;
    }
    for (const loan of accounts) {
        if (loan.loanTermMonths === null || !loan.loanAutopay || loan.loanFromAccountId === loan.id) {
            continue;
        }
        const from = accounts.find((account) => account.id === loan.loanFromAccountId);
        if (!from || from.currency !== loan.currency) {
            continue;
        }
        const state = yield* readLoan(db, loan.id, now);
        // A payment before tracking began would never advance the installment.
        if (!state || state.calendar.dayKey(write.date) < state.calendar.dayKey(state.trackedSince.getTime())) {
            continue;
        }
        const { next } = loanStanding({ ...state, decimals: decimalsFor(loan.currency), today: now });
        if (next && next.principal > 0) {
            loans.push({
                amount: next.amount,
                currency: loan.currency,
                due: next.due,
                fromAccountId: from.id,
                loanId: loan.id,
            });
        }
    }
    return loans;
});

const gatherFacts = Effect.fn("PendingWrites.gatherFacts")(function* gatherFacts(
    db: Database,
    write: PendingWrite,
    batch: Batch,
    now: Date
) {
    const accounts = yield* listActive(db);
    return {
        ...batch,
        filedAt: now.getTime(),
        banks: accounts.filter((account) => !isPerson(account)),
        cards: yield* Meta.get(db, "walletCards"),
        category: {
            fallback: yield* firstCategory(db, write.income),
            known: yield* knownCategory(db, write),
            lookups: yield* readRemoteEnrichment(db),
        },
        deviceCurrency: firstLocale()?.currencyCode ?? null,
        filed: yield* filedRows(db, batch.ledger, write),
        ledgerCurrency: yield* Meta.get(db, "currency"),
        loans: yield* openLoans(db, accounts, write, now),
        subscriptions: yield* openSubscriptions(db, write),
    } satisfies PendingWriteFacts;
});

type Landing = Extract<PendingWriteDecision, { kind: "land" }>;

const writeLanding = Effect.fn("PendingWrites.writeLanding")(function* writeLanding(
    db: Database,
    { currency, landing, parentId }: Landing,
    now: Date
) {
    const result = yield* backfillInTransaction(
        db,
        parentId,
        DateTime.toDate(DateTime.makeUnsafe(Math.max(now.getTime(), landing.getTime())))
    );
    const id = occurrenceId(parentId, landing);
    const period = result?.pending.find((row) => row.id === id)?.occurrencePeriod;
    const owner = result?.pending.at(-1)?.id === id ? result.legacy : null;
    const [written] = yield* attempt("read", () =>
        db
            .select({
                id: transactions.id,
                amount: transactions.amount,
                date: transactions.date,
                note: transactions.note,
                recurringAnchorDay: transactions.recurringAnchorDay,
            })
            .from(transactions)
            .where(
                and(
                    isNull(transactions.deletedAt),
                    or(
                        eq(transactions.id, id),
                        owner ? eq(transactions.id, owner) : undefined,
                        period
                            ? and(
                                  isNotNull(transactions.occurrencePeriod),
                                  eq(occurrenceSlotSql(transactions.occurrencePeriod), occurrenceSlot(period))
                              )
                            : undefined
                    )
                )
            )
            .orderBy(desc(eq(transactions.id, id)))
            .limit(1)
    );
    return written ? { ...written, currency } : null;
});

const decideInTransaction = Effect.fn("PendingWrites.decideInTransaction")(function* decideInTransaction(
    db: Database,
    write: PendingWrite,
    batch: Batch,
    now: Date,
    expected?: Extract<PendingWriteDecision, { kind: "loan" }>
) {
    const facts = yield* gatherFacts(db, write, batch, now);
    const zone = yield* ledgerZoneOf(db);
    let decision = decidePendingWrite(write, facts, zone);
    if (
        expected &&
        decision.kind === "loan" &&
        (decision.loanId !== expected.loanId || decision.fromAccountId !== expected.fromAccountId)
    ) {
        decision = decidePendingWrite(write, { ...facts, loans: [] }, zone);
    }
    // A repayment that misses the loan must stay a draft, even if a subscription could land here.
    if (batch.repayment && decision.kind !== "loan" && decision.kind !== "duplicate") {
        return { debt: batch.repayment, kind: "draft" } as const;
    }
    if (decision.kind !== "land") {
        return decision;
    }
    if (isDismissedPurchase(write)) {
        return decision.otherwise;
    }
    const occurrence = yield* writeLanding(db, decision, now);
    return occurrence ? ({ filing: decision.filing, kind: "settle", occurrence } as const) : decision.otherwise;
});

const writeError = (cause: unknown) => new PendingWritesError({ cause, operation: "write" });

const decide = Effect.fn("PendingWrites.decide")(function* decide(
    db: Database,
    write: PendingWrite,
    batch: Batch,
    now: Date
) {
    const decision = yield* transaction(db, decideInTransaction(db, write, batch, now), writeError);
    if (decision.kind !== "loan") {
        return decision;
    }
    return yield* transaction(
        db,
        Effect.gen(function* payLoan() {
            // A manual payment or an account edit can change which installment is due between transactions.
            const ledger = yield* readLedger(db);
            const fresh = yield* decideInTransaction(db, write, { ...batch, ledger }, now, decision);
            if (fresh.kind !== "loan") {
                return fresh;
            }
            if (isDismissedPurchase(write)) {
                return { kind: "drop" } as const;
            }
            const transferId = yield* recordLoanPaymentInTransaction(
                db,
                {
                    amount: write.amount,
                    date: DateTime.toDate(DateTime.makeUnsafe(write.date)),
                    fromAccountId: fresh.fromAccountId,
                    loanId: fresh.loanId,
                    note: write.note,
                },
                now
            );
            const at = now.getTime();
            const { key, source } = fresh.filing;
            const next = remember(
                ledger,
                { at, date: write.date, id: write.id, key, source, txId: LOAN_PREFIX + transferId },
                at
            );
            yield* Meta.set(db, "pendingWriteLedger", next);
            return { kind: "paid", ledger: next } as const;
        }),
        writeError
    );
});

const settleOccurrence = Effect.fn("PendingWrites.settleOccurrence")(function* settleOccurrence(
    db: Database,
    write: PendingWrite,
    settled: SettledOccurrence,
    now: Date
) {
    if (settled.date.getTime() !== write.date) {
        const date = DateTime.toDate(DateTime.makeUnsafe(write.date));
        const zone = yield* ledgerZoneOf(db);
        const { startOfDay, firstOfMonth } = zonedCalendar(zone);
        yield* attempt("write", () =>
            db
                .update(transactions)
                .set({
                    amountUsd: null,
                    date,
                    day: startOfDay(date),
                    month: firstOfMonth(date),
                    recurringAnchorDay: anchorDayOf(settled, zone),
                    updatedAt: now,
                })
                .where(eq(transactions.id, settled.id))
        );
    }
    if (Math.abs(settled.amount - write.amount) > AMOUNT_EPSILON) {
        yield* attempt("write", () =>
            db
                .update(transactions)
                .set({ amount: write.amount, amountUsd: null, updatedAt: now })
                .where(eq(transactions.id, settled.id))
        );
        yield* rememberRepriced(db, {
            currency: settled.currency,
            from: settled.amount,
            note: settled.note,
            to: write.amount,
        });
    }
    return settled.id;
});

type Filed = Extract<PendingWriteDecision, { kind: "file" | "merge" | "settle" }>;

const createEntry = Effect.fn("PendingWrites.createEntry")(function* createEntry(
    db: Database,
    write: PendingWrite,
    { account, autolog, categoryId, currency, logoCandidate, lookup, note }: Extract<Filed, { kind: "file" }>,
    now: Date
) {
    const captured = capturedAt(write);
    const fee = yield* attemptSync("read", () =>
        usualCardFee(db, { account, categoryId, currency, income: write.income, merchant: note })
    );
    const id = yield* transactionsRepo.createInTransaction(
        db,
        {
            accountId: account?.id ?? null,
            amount: write.amount,
            categoryId,
            currency,
            date: DateTime.toDate(DateTime.makeUnsafe(write.date)),
            details: null,
            fee,
            income: write.income,
            note,
        },
        {
            id: write.captureId ?? inboundEntryId(write.id) ?? undefined,
            logoCandidate,
            writtenAt:
                captured === null ? undefined : DateTime.toDate(DateTime.makeUnsafe(Math.min(captured, now.getTime()))),
        }
    );
    if (lookup) {
        yield* queueEnrichment(db, id);
    }
    if (countsAsAutolog(autolog)) {
        yield* attempt("write", () => db.update(transactions).set({ unreviewed: true }).where(eq(transactions.id, id)));
    }
    return id;
});

const filedRow = Effect.fn("PendingWrites.filedRow")(function* filedRow(
    db: Database,
    write: PendingWrite,
    decision: Filed,
    now: Date
) {
    if (decision.kind === "merge") {
        return decision.txId;
    }
    if (decision.kind === "settle") {
        return yield* settleOccurrence(db, write, decision.occurrence, now);
    }
    return yield* createEntry(db, write, decision, now);
});

const fileDecision = Effect.fn("PendingWrites.fileDecision")(function* fileDecision(
    db: Database,
    write: PendingWrite,
    decision: Filed,
    batch: Pick<Batch, "ledger" | "usage">,
    now: Date
) {
    const at = now.getTime();
    const { card, key, source, wallet } = decision.filing;
    return yield* transaction(
        db,
        Effect.gen(function* file() {
            const txId = yield* filedRow(db, write, decision, now);
            const counted =
                decision.kind === "file" &&
                countsAsAutolog(decision.autolog) &&
                (yield* readAutologAccess(db)) === "free";
            const usage = counted ? yield* countAutologEntry(db, batch.usage, at) : batch.usage;
            const ledger = remember(batch.ledger, { at, date: write.date, id: write.id, key, source, txId }, at);
            yield* Meta.set(db, "pendingWriteLedger", ledger);
            if (wallet && !txId.startsWith(LOAN_PREFIX)) {
                yield* rememberWalletEntry(db, txId, at, wallet.push);
            }
            if (card && !txId.startsWith(LOAN_PREFIX)) {
                yield* rememberCard(db, card.text, write.date, card.waits ? txId : null);
            }
            return { ledger, usage };
        }),
        (cause) => new PendingWritesError({ cause, operation: "write" })
    );
});

type Reverse = Extract<PendingWriteDecision, { kind: "reverse" }>;

const reverseDecision = Effect.fn("PendingWrites.reverseDecision")(function* reverseDecision(
    db: Database,
    write: PendingWrite,
    decision: Reverse,
    ledger: LedgerEntry[],
    now: Date
) {
    const at = now.getTime();
    const { key, source } = decision.filing;
    return yield* transaction(
        db,
        Effect.gen(function* reverse() {
            // The editor can commit between the decision and this transaction.
            const filed = yield* filedRows(db, ledger, write);
            if (reversedMatch(write, { filed, ledger }, decision.account)?.id !== decision.txId) {
                return ledger;
            }
            yield* tombstone(db, "row", decision.txId, now);
            const next = remember(
                ledger,
                { at, date: write.date, id: write.id, key, reversal: true, source, txId: decision.txId },
                at
            );
            yield* Meta.set(db, "pendingWriteLedger", next);
            return next;
        }),
        (cause) => new PendingWritesError({ cause, operation: "write" })
    );
});

const openPlans = (db: Database, now: Date) =>
    readPlans(db, now).map(({ plan, purchase, standing }) => ({
        currency: plan.currency,
        id: plan.id,
        installmentsTotal: standing.installmentsTotal,
        note: purchase?.note ?? "",
        rows: standing.rows.map(({ owed, remaining, row, status }) => ({
            owed,
            remaining,
            sequence: row.sequence,
            status,
        })),
    }));

const draftDebt = Effect.fn("PendingWrites.draftDebt")(function* draftDebt(
    db: Database,
    write: PendingWrite,
    found: NotificationDebt,
    ledger: LedgerEntry[],
    now: Date
) {
    if (alreadyApplied(ledger, write)) {
        return ledger;
    }
    const at = now.getTime();
    const plans = found.installment === null ? [] : yield* attemptSync("read", () => openPlans(db, now));
    const draft = { ...found, planId: matchInstallmentPlan(plans, found) };
    return yield* transaction(
        db,
        Effect.gen(function* file() {
            const drafts = yield* Meta.get(db, "notificationDebts");
            yield* Meta.set(db, "notificationDebts", [...drafts.filter((kept) => kept.id !== draft.id), draft]);
            const key = write.dedupeKey?.trim() || null;
            const next = remember(ledger, { at, date: write.date, id: write.id, key, txId: draft.id }, at);
            yield* Meta.set(db, "pendingWriteLedger", next);
            return next;
        }),
        (cause) => new PendingWritesError({ cause, operation: "write" })
    );
});

const isDismissedPurchase = (job: PendingWrite) => {
    if (dismissed.has(job.id)) {
        return true;
    }
    const key = job.dedupeKey?.trim();
    const dates = key ? dismissedPurchases.get(key) : undefined;
    return dates !== undefined && [...dates].some((date) => Math.abs(date - job.date) <= WALLET_DEDUPE_WINDOW_MS);
};

const rememberDismissedPurchases = (jobs: readonly PendingWrite[]) => {
    for (const job of jobs) {
        const key = job.dedupeKey?.trim();
        if (key && dismissed.has(job.id)) {
            rememberDismissedPurchase(key, job.date);
        }
    }
};

function readQueued(queued: PendingWrite, reads: NotificationReads | undefined) {
    const debt = readDebt(queued, reads);
    if (!debt) {
        const write = readNotification(queued, reads);
        return { amountText: write?.amountText ?? null, debt, write };
    }
    if (debt.verb !== "paidBack") {
        return { amountText: debt.amountText, debt, write: null };
    }
    // A debt classification suppresses the purchase read. Check the posted debit locally in that case.
    const debit = readNotification(queued, reads?.get(queued.id)?.kind === "debt" ? undefined : reads);
    const write = debit && canPayLoan(debit) && debit.amount === debt.amount ? debit : null;
    return { amountText: debt.amountText, debt, write };
}

interface Filings {
    readonly ledger: LedgerEntry[];
    readonly usage: Batch["usage"];
}

interface ApplyOptions {
    readonly captured?: ReadonlySet<string>;
    readonly knownAccess?: AutologAccess;
    readonly now: Date;
    readonly reads?: NotificationReads;
}

/** Runs in one write with its look at the last erase, which can commit between any two and must not get a row back. */
const applyInTransaction = Effect.fn("PendingWrites.applyInTransaction")(function* applyInTransaction(
    db: Database,
    queued: PendingWrite,
    before: Filings,
    { captured, knownAccess, now, reads }: ApplyOptions
) {
    const nothing = { ...before, applied: 0, filed: null };
    if (isDismissedPurchase(queued) || (yield* isErasedCapture(db, queued))) {
        return nothing;
    }
    const at = now.getTime();
    const { ledger, usage } = before;
    const { amountText, debt, write } = readQueued(queued, reads);
    if (queued.text && !queued.textRead) {
        yield* rememberNotification(db, { amountText, at: queued.date, text: queued.text }, WALLET_DEDUPE_WINDOW_MS);
    }
    if (!write) {
        return debt ? { ...nothing, ledger: yield* draftDebt(db, queued, debt, ledger, now) } : nothing;
    }
    if (yield* filedElsewhere(db, write)) {
        return nothing;
    }
    const access = knownAccess ?? (yield* readAutologAccess(db));
    const decision = yield* decide(db, write, { access, captured, ledger, repayment: debt, usage }, now);
    if (decision.kind === "draft") {
        return { ...nothing, ledger: yield* draftDebt(db, queued, decision.debt, ledger, now) };
    }
    if (decision.kind === "paid") {
        return { ...nothing, applied: 1, ledger: decision.ledger };
    }
    if (isDismissedPurchase(queued)) {
        return nothing;
    }
    if (decision.kind === "duplicate") {
        if (!decision.relink) {
            return nothing;
        }
        const entry = {
            at,
            date: write.date,
            id: write.id,
            key: decision.filing?.key ?? null,
            source: decision.filing?.source,
            txId: decision.txId,
            ...(write.reversal && { reversal: true }),
        };
        const relinked = remember(ledger, entry, at);
        yield* Meta.set(db, "pendingWriteLedger", relinked);
        return { ...nothing, ledger: relinked };
    }
    if (decision.kind === "drop") {
        // Dropping beats inventing a category the user never made.
        yield* Effect.logWarning("[outlayr] dropped a queued entry with no category");
        return nothing;
    }
    if (decision.kind === "hold") {
        // One purchase's authorization and settlement can share a claim; the person decides on it once.
        if (settlesHeldPurchase(write, yield* readAutologWaiting(db))) {
            return nothing;
        }
        const held = write.text ? { ...write, textRead: true } : write;
        return { ...nothing, usage: yield* holdAutologWrite(db, usage, held, at) };
    }
    if (decision.kind === "reverse") {
        return { ...nothing, ledger: yield* reverseDecision(db, write, decision, ledger, now) };
    }
    const after = yield* fileDecision(db, write, decision, before, now);
    if (decision.kind === "merge" && decision.attach !== null) {
        const { attach, txId } = decision;
        const opened = yield* attemptSync("account", () => getAccountById(db, attach));
        if (opened) {
            yield* transactionsRepo.attachAccount(db, txId, opened, now);
        }
    }
    return {
        ...after,
        applied: 1,
        filed: decision.kind === "file" ? { autolog: decision.autolog, id: write.id, income: write.income } : null,
    };
});

// Each pending write is recorded against its row in the same SQLite transaction as the insert, which collapses the
// queue's at-least-once delivery to exactly once.
export const applyPendingWrites = Effect.fn("PendingWrites.applyPendingWrites")(function* applyPendingWrites(
    db: Database,
    jobs: PendingWrite[],
    now: Date = new Date(),
    knownAccess?: AutologAccess,
    reads?: NotificationReads,
    captured?: ReadonlySet<string>
) {
    if (jobs.length === 0) {
        return NOTHING_DRAINED;
    }
    rememberDismissedPurchases(jobs);
    let batch: Filings = {
        ledger: yield* readLedger(db),
        usage: yield* readAutologUsage(db, now.getTime()),
    };
    let applied = 0;
    let autologged = 0;

    // Exactly-once depends on this pending write seeing the ledger row the previous one's SQLite transaction
    // committed, so they must land one at a time.
    for (const queued of jobs) {
        const options = { captured, knownAccess, now, reads };
        const done = yield* transaction(db, applyInTransaction(db, queued, batch, options), writeError);
        batch = { ledger: done.ledger, usage: done.usage };
        applied += done.applied;
        if (done.filed !== null) {
            const { autolog, id, income } = done.filed;
            filedFresh.set(id, { date: queued.date, key: queued.dedupeKey?.trim() });
            captureEntrySaved({ income, mode: "create", source: autolog });
            autologged += autologExpenseCount(autolog, income);
        }
    }

    return { applied, autologged } satisfies DrainResult;
});

// The intent's category (case-insensitive: Siri picks the casing), else where this merchant was filed last time.
const knownCategory = Effect.fn("PendingWrites.knownCategory")(function* knownCategory(
    db: Database,
    job: PendingWrite
) {
    if (job.categoryId) {
        const { categoryId } = job;
        const byId = yield* attempt("read", () =>
            db
                .select({ id: categories.id })
                .from(categories)
                .where(
                    and(eq(categories.id, categoryId), eq(categories.income, job.income), isNull(categories.deletedAt))
                )
                .limit(1)
        );
        if (byId[0]) {
            return byId[0].id;
        }
    }
    if (job.category) {
        const { category } = job;
        const named = yield* attempt("read", () =>
            db
                .select({ id: categories.id })
                .from(categories)
                .where(
                    and(
                        like(categories.name, category),
                        eq(categories.income, job.income),
                        isNull(categories.deletedAt)
                    )
                )
                .limit(1)
        );
        if (named[0]) {
            return named[0].id;
        }
    }

    const note = job.note.trim();
    if (note) {
        const seenBefore = yield* attempt("read", () =>
            db
                .select({ categoryId: transactions.categoryId })
                .from(transactions)
                .where(
                    and(
                        eq(filedNote, sql`lower(${note})`),
                        eq(transactions.income, job.income),
                        isNull(transactions.deletedAt)
                    )
                )
                .orderBy(desc(transactions.date))
                .limit(1)
        );
        const previous = seenBefore[0]?.categoryId;
        if (previous) {
            return previous;
        }
    }
    return null;
});

const firstCategory = Effect.fn("PendingWrites.firstCategory")(function* firstCategory(db: Database, income: boolean) {
    const fallback = yield* attempt("read", () =>
        db
            .select({ id: categories.id })
            .from(categories)
            .where(and(eq(categories.income, income), isNull(categories.parentId), isNull(categories.deletedAt)))
            .limit(1)
    );
    return fallback[0]?.id ?? null;
});

interface LocalPhase {
    claimed: ClaimedWrites;
    pending: readonly PendingWrite[];
    result: DrainResult;
}

const makePhase = () => Deferred.makeUnsafe<LocalPhase | null>();
type Phase = ReturnType<typeof makePhase>;

interface Drain {
    done: Deferred.Deferred<DrainResult, DrainFailure>;
    // A held-capture settlement owns the drain but cannot accept a rerun.
    phase: Phase | null;
    rerun: Phase | null;
}

let draining: Drain | null = null;

// A switch keeps the drains shut until its reload: a pass claiming after the strict drain would commit into the old
// ledger, and the reload kills it before release, so the next launch files the same capture again.
let closed = false;

export const closeDrains = Effect.fn("PendingWrites.closeDrains")(function* closeDrains() {
    // Closed before the wait: a pass starting while it waits must not claim into the ledger being left.
    closed = true;
    for (let pass = draining; pass !== null; pass = draining) {
        yield* Deferred.await(pass.done).pipe(Effect.ignore);
    }
});

export function reopenDrains(): void {
    closed = false;
}

/** Check and close in one synchronous step, so two transitions can never both believe they own the gate. */
export function acquireDrains(): boolean {
    if (closed) {
        return false;
    }
    closed = true;
    return true;
}

// One drain at a time: `claimPendingWrites` re-returns an unreleased claim (crash recovery), so overlapping drains
// get the same jobs, both pass `alreadyApplied`, and insert twice. Mount and a cold launch's first "active" overlap.
// "join" settles on another caller's pass, so its callbacks run too; "own" waits one out so its own callbacks run.
export type DrainMode = "join" | "own" | { walletWrite: string };

const waitForWrite = Effect.fn("PendingWrites.waitForWrite")(function* waitForWrite(
    id: string,
    pass: Deferred.Deferred<DrainResult, DrainFailure>,
    phase: Phase,
    next?: Phase
) {
    let local = yield* Deferred.await(phase);
    // A push can arrive after the foreground pass claimed its queue. Its write belongs to the rerun.
    if (next && local && !local.claimed.jobs.some((job) => job.id === id)) {
        local = yield* Deferred.await(next);
    }
    if (local && !local.pending.some((job) => job.id === id)) {
        return local.result;
    }
    return yield* Deferred.await(pass);
});

export const drainPendingWrites = Effect.fn("PendingWrites.drainPendingWrites")(function* drainPendingWrites(
    db: Database,
    claim: () => ClaimedWrites,
    release: (claimed: ClaimedWrites) => void,
    reader?: NotificationReader,
    mode: DrainMode = "join"
) {
    // "own" is the strict pass a switch settles with: it runs past a close, where a "join" must not claim.
    if (closed && mode !== "own") {
        return NOTHING_DRAINED;
    }
    if (mode === "own") {
        for (let pass = draining; pass !== null; pass = draining) {
            yield* Deferred.await(pass.done).pipe(Effect.ignore);
        }
    } else {
        // A settle never reads `rerun`, so a join that waited on one has to start its own pass.
        for (let pass = draining; pass !== null && pass.phase === null; pass = draining) {
            yield* Deferred.await(pass.done).pipe(Effect.ignore);
        }
        if (closed) {
            return NOTHING_DRAINED;
        }
        if (draining !== null && draining.phase !== null) {
            draining.rerun ??= makePhase();
            return yield* mode === "join"
                ? Deferred.await(draining.done)
                : waitForWrite(mode.walletWrite, draining.done, draining.phase, draining.rerun);
        }
    }
    const first = makePhase();
    const pass: Drain = { done: Deferred.makeUnsafe(), phase: first, rerun: null };
    draining = pass;
    const run = Effect.gen(function* drainUntilSettled() {
        let applied = 0;
        let autologged = 0;
        while (pass.phase) {
            const drained = yield* runDrain(db, claim, release, pass.phase, reader);
            applied += drained.applied;
            autologged += drained.autologged;
            pass.phase = pass.rerun;
            pass.rerun = null;
        }
        return { applied, autologged } satisfies DrainResult;
    }).pipe(
        Effect.onExit((exit) =>
            Effect.gen(function* finish() {
                draining = null;
                // A failed claim must also wake taps waiting for a phase it never reached.
                if (pass.phase) {
                    yield* Deferred.succeed(pass.phase, null);
                }
                if (pass.rerun) {
                    yield* Deferred.succeed(pass.rerun, null);
                }
                yield* Deferred.done(pass.done, exit);
            })
        ),
        Effect.uninterruptible
    );
    if (mode === "join" || mode === "own") {
        return yield* run;
    }
    yield* Effect.forkDetach(run.pipe(Effect.catchCause((cause) => Effect.logWarning("Pending writes failed", cause))));
    return yield* waitForWrite(mode.walletWrite, pass.done, first);
});

type DrainFailure = Effect.Error<ReturnType<typeof runDrain>>;

// A settle chunk commits its filings before dropping its holds: a crash in that gap leaves held ids the ledger already
// has, and a retry would file them again once they aged out of it.
/** In one write with its read, or it puts back what an erase dropped between them. Answers the ones left. */
const dropWaiting = Effect.fn("PendingWrites.dropWaiting")(function* dropWaiting(
    db: Database,
    isDone: (write: PendingWrite) => boolean
) {
    return yield* transaction(
        db,
        Effect.gen(function* drop() {
            const waiting = yield* readAutologWaiting(db);
            const kept = waiting.filter((write) => !isDone(write));
            if (kept.length < waiting.length) {
                yield* writeAutologWaiting(db, kept);
            }
            return kept;
        }),
        writeError
    );
});

const reconcileHeldCaptures = Effect.fn("PendingWrites.reconcileHeldCaptures")(function* reconcileHeldCaptures(
    db: Database
) {
    if ((yield* readAutologWaiting(db)).length === 0) {
        return [];
    }
    const filed = new Set((yield* readLedger(db)).map((entry) => entry.id));
    return yield* dropWaiting(db, (write) => filed.has(write.id));
});

function settlesHeldPurchase(job: PendingWrite, waiting: readonly PendingWrite[]): boolean {
    const key = job.dedupeKey?.trim();
    if (!key) {
        return false;
    }
    return waiting.some((write) => {
        const held = write.dedupeKey?.trim();
        return held === key && Math.abs(write.date - job.date) <= WALLET_DEDUPE_WINDOW_MS;
    });
}

function splitClaim(jobs: PendingWrite[], access: AutologAccess, usage: Batch["usage"], now: number) {
    const local: PendingWrite[] = [];
    const pending: PendingWrite[] = [];
    const chargeable = jobs.filter((job) => countsAsAutolog(autologSourceOf(job))).length;
    const { used } = monthUsage(usage, now);
    const contested = access !== "open" && used < FREE_FILLED_PER_MONTH && used + chargeable > FREE_FILLED_PER_MONTH;
    for (const job of jobs) {
        if (job.text?.trim()) {
            pending.push(job);
            continue;
        }
        const key = job.dedupeKey?.trim();
        // The first capture supplies the surviving row, even across currencies. A delayed Wallet write can
        // itself match a later one, so check the entire delayed prefix, not just the bank pushes.
        const blocked = pending.some(
            (earlier) =>
                (key && earlier.dedupeKey && Math.abs(earlier.date - job.date) <= WALLET_DEDUPE_WINDOW_MS) ||
                (key && earlier.dedupeKey?.trim() === key) ||
                contested
        );
        if (blocked) {
            pending.push(job);
        } else {
            local.push(job);
        }
    }
    return { local, pending };
}

const runDrain = Effect.fn("PendingWrites.runDrain")(function* runDrain(
    db: Database,
    claim: () => ClaimedWrites,
    release: (claimed: ClaimedWrites) => void,
    phase: Phase,
    reader?: NotificationReader
) {
    const claimed = yield* attemptSync("claim", claim);
    const waiting = yield* reconcileHeldCaptures(db);
    if (claimed.names.length === 0 && claimed.jobs.length === 0) {
        yield* Deferred.succeed(phase, { claimed, pending: [], result: NOTHING_DRAINED });
        return NOTHING_DRAINED;
    }
    const held = new Set(waiting.map((write) => write.id));
    // A replayed claim of a hold, or a later Wallet callback for a held purchase, would enter that purchase twice.
    const jobs = claimed.jobs.filter((job) => !(held.has(job.id) || settlesHeldPurchase(job, waiting)));
    const access = yield* readAutologAccess(db);
    const now = yield* DateTime.nowAsDate;
    const { local, pending } =
        reader && jobs.some((job) => job.text?.trim())
            ? splitClaim(jobs, access, yield* readAutologUsage(db, now.getTime()), now.getTime())
            : { local: jobs, pending: [] };
    if (local.length > 0 && pending.length > 0) {
        rememberDismissedPurchases(jobs);
    }
    const early = yield* applyPendingWrites(db, local, now, undefined, undefined, claimed.captured);
    if (early.autologged > 0) {
        yield* Meta.set(db, "reviewPending", true);
    }
    yield* Deferred.succeed(phase, { claimed, pending, result: early });
    const reads = reader && pending.length > 0 ? yield* reader(db, pending) : undefined;
    // Sampled after the reads: an entry opened meanwhile has a newer version, and these writes must land after it.
    const late = yield* applyPendingWrites(db, pending, yield* DateTime.nowAsDate, undefined, reads, claimed.captured);
    if (late.autologged > 0) {
        yield* Meta.set(db, "reviewPending", true);
    }
    yield* attemptSync("release", () => {
        release(claimed);
    });
    return { applied: early.applied + late.applied, autologged: early.autologged + late.autologged };
});

/**
 * Files the held captures the person picked and drops the rest. A drain must never release them by itself: a Pro
 * upgrade would otherwise enter every held charge at once and rewrite balances nobody reviewed.
 */
export const settleHeldCaptures = Effect.fn("PendingWrites.settleHeldCaptures")(function* settleHeldCaptures(
    db: Database,
    { add, shown }: { add: ReadonlySet<string>; shown: ReadonlySet<string> },
    reader?: NotificationReader,
    discard?: (writes: readonly PendingWrite[]) => void
) {
    if (closed) {
        return NOTHING_DRAINED;
    }
    for (let pass = draining; pass !== null; pass = draining) {
        yield* Deferred.await(pass.done).pipe(Effect.ignore);
    }
    // Re-checked after the wait: a ledger switch during it leaves no pass to join, and this one must not claim.
    if (closed) {
        return NOTHING_DRAINED;
    }
    const pass = Deferred.makeUnsafe<DrainResult, DrainFailure>();
    draining = { done: pass, phase: null, rerun: null };
    return yield* Effect.gen(function* settle() {
        yield* reconcileHeldCaptures(db);
        const access = yield* readAutologAccess(db);
        if (access !== "open") {
            return NOTHING_DRAINED;
        }
        const waiting = yield* readAutologWaiting(db);
        const chosen = waiting
            .filter((write) => shown.has(write.id) && add.has(write.id))
            .sort((a, b) => a.date - b.date);
        const unread = chosen.filter((write) => !write.textRead);
        const reads = reader && unread.length > 0 ? yield* reader(db, unread) : undefined;
        const now = yield* DateTime.nowAsDate;
        let applied = 0;
        let autologged = 0;
        let stopped = false;
        for (let start = 0; start < chosen.length; start += SETTLE_CHUNK) {
            // Access can close under the sheet; the rest stay held for a later choice.
            if ((yield* readAutologAccess(db)) !== "open") {
                stopped = true;
                break;
            }
            const chunk = chosen.slice(start, start + SETTLE_CHUNK);
            const filed = yield* applyPendingWrites(db, chunk, now, "open", reads);
            applied += filed.applied;
            autologged += filed.autologged;
            const ids = new Set(chunk.map((write) => write.id));
            yield* dropWaiting(db, (write) => ids.has(write.id));
        }
        if (!stopped && (yield* readAutologAccess(db)) === "open") {
            const waitingNow = yield* readAutologWaiting(db);
            const dropped = waitingNow.filter((write) => shown.has(write.id) && !add.has(write.id));
            // Dismissed before the drop: a replayed claim would otherwise file a capture the person skipped.
            discard?.(dropped);
            for (const write of dropped) {
                dismissPendingWrite(write.id);
                const key = write.dedupeKey?.trim();
                if (key) {
                    restoreDismissedPurchase(key, write.date);
                }
            }
            yield* dropWaiting(db, (write) => shown.has(write.id));
        }
        if (applied > 0) {
            yield* Meta.set(db, "reviewPending", true);
        }
        return { applied, autologged } satisfies DrainResult;
    }).pipe(
        Effect.onExit((exit) =>
            Effect.suspend(() => {
                draining = null;
                return Deferred.done(pass, exit);
            })
        ),
        Effect.uninterruptible
    );
});
