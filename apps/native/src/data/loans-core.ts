import { accountBalance } from "@outlayr/money/account-balance";
import { decimalsFor } from "@outlayr/money/currency";
import { splitLoanPayment } from "@outlayr/money/loan";
import type { LoanPayment, LoanTerms } from "@outlayr/money/loan";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { feeSideOf } from "@outlayr/money/transfer-row";
import type { TransferInput } from "@outlayr/money/transfer-row";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { ZonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { installmentPlans, transactionSplits, transactions, transfers } from "@/db/schema";
import { transaction } from "@/db/transaction";

import { getAccountById } from "./accounts-core";
import type { Account } from "./accounts-core";
import { settledAccountCellQuery, toCurrencyCells } from "./cell-query";
import { tombstone } from "./deletion-plan";
import { ledgerZoneOf } from "./ledger-zone";
import { getTransactionById, transactionsRepo } from "./transactions-core";
import {
    settledOutsideMoveQuery,
    settledOutsidePaymentQuery,
    settledTransferInboundQuery,
    settledTransferOutboundQuery,
    toTransferCell,
} from "./transfer-cells";
import { stageTransfer } from "./transfers-core";
import { loadValuationIn } from "./valuation-source";

const LOAN_INTEREST_NOTE = "Interest";

const LoansOperation = Schema.Literals(["link-expense", "read", "record-payment", "unlink-payment"]);

const LoanRejection = Schema.Literals([
    "currency-mismatch",
    "fee-row",
    "from-missing",
    "has-fee",
    "installment",
    "loan-missing",
    "no-account",
    "not-expense",
    "not-loan",
    "not-loan-transfer",
    "payment-not-positive",
    "payment-not-principal",
    "payment-over-balance",
    "recurring",
    "same-account",
    "split",
    "transaction-missing",
    "transfer-missing",
]);

type LoanOperation = typeof LoansOperation.Type;
type LoanRejectionReason = typeof LoanRejection.Type;

const REJECTION_TEXT: Record<LoanRejectionReason, string> = {
    "currency-mismatch": "A loan payment must use the loan's currency",
    "fee-row": "A fee cannot be linked to a loan",
    "from-missing": "The paying account no longer exists",
    "has-fee": "An entry with a fee cannot be linked to a loan",
    installment: "An installment cannot be linked to a loan",
    "loan-missing": "The loan no longer exists",
    "no-account": "The entry needs an account before it can be linked",
    "not-expense": "Only an expense can be linked to a loan",
    "not-loan": "The account is not a loan",
    "not-loan-transfer": "The transfer does not pay a loan",
    "payment-not-positive": "A loan payment must be positive",
    "payment-not-principal": "The payment does not cover any principal",
    "payment-over-balance": "A loan payment cannot exceed the balance plus its interest",
    recurring: "A recurring charge cannot be linked to a loan",
    "same-account": "The paying account cannot be the loan itself",
    split: "A split entry cannot be linked to a loan",
    "transaction-missing": "The entry no longer exists",
    "transfer-missing": "The transfer no longer exists",
};

export class LoansError extends Schema.TaggedError<LoansError>()("LoansError", {
    cause: Schema.optional(Schema.Defect()),
    operation: LoansOperation,
    reason: Schema.optional(LoanRejection),
}) {
    override get message(): string {
        return this.reason === undefined ? `Loans ${this.operation} failed` : REJECTION_TEXT[this.reason];
    }
}

const query = <A>(operation: LoanOperation, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new LoansError({ cause, operation }), try: run });

const read = <A>(operation: LoanOperation, run: () => A) =>
    Effect.try({ catch: (cause) => new LoansError({ cause, operation }), try: run });

const asLoansError = (operation: LoanOperation) => (cause: unknown) =>
    cause instanceof LoansError ? cause : new LoansError({ cause, operation });

function liveTransfer(db: Database, id: string) {
    const [row] = db
        .select()
        .from(transfers)
        .where(and(eq(transfers.id, id), isNull(transfers.deletedAt)))
        .limit(1)
        .all();
    return row ?? null;
}

const requireLoan = Effect.fn("Loans.requireLoan")(function* requireLoan(
    operation: LoanOperation,
    db: Database,
    loanId: string
) {
    const loan = yield* read(operation, () => getAccountById(db, loanId));
    if (loan === null) {
        return yield* new LoansError({ operation, reason: "loan-missing" });
    }
    if (loan.loanTermMonths === null) {
        return yield* new LoansError({ operation, reason: "not-loan" });
    }
    return loan;
});

export function loanTermsOf(loan: Account, calendar: ZonedCalendar): LoanTerms {
    const firstDue = loan.loanFirstDue ?? loan.initialBalanceDate;
    return {
        annualRate: loan.interestRate ?? null,
        firstDue,
        payment: loan.loanPayment ?? 0,
        paymentDay: loan.paymentDay ?? calendar.parts(firstDue.getTime()).date,
        principal: loan.loanPrincipal ?? 0,
        termMonths: loan.loanTermMonths ?? 0,
    };
}

export function loanOwed(balanceTotal: number, currency: string): number {
    return roundMoney(Math.max(0, -balanceTotal), decimalsFor(currency));
}

export function trackedLoanPayments<T extends { date: Date }>(
    rows: readonly T[],
    trackedSince: Date,
    calendar: ZonedCalendar
): T[] {
    const trackedDay = calendar.dayKey(trackedSince.getTime());
    return rows.filter((row) => calendar.dayKey(row.date.getTime()) >= trackedDay);
}

export function liveLoanPayments(db: Database, loanId: string) {
    return db
        .select({ amount: transfers.toAmount, date: transfers.date, id: transfers.id })
        .from(transfers)
        .where(
            and(
                isNull(transfers.deletedAt),
                eq(transfers.toAccountId, loanId),
                ne(transfers.fromAccountId, loanId),
                isNull(transfers.installmentPlanId),
                isNull(transfers.splitForId)
            )
        )
        .orderBy(asc(transfers.date));
}

export interface LoanRead {
    account: Account;
    calendar: ZonedCalendar;
    owed: number;
    payments: LoanPayment[];
    terms: LoanTerms;
    trackedSince: Date;
}

const loanState = Effect.fn("Loans.loanState")(function* loanState(db: Database, loan: Account, at: Date) {
    const zone = yield* ledgerZoneOf(db).pipe(Effect.mapError(asLoansError("read")));
    const calendar = zonedCalendar(zone);
    const valuation = yield* loadValuationIn(db, loan.currency).pipe(Effect.mapError(asLoansError("read")));
    // Importing the account hooks here would pull the pending-write drain back into itself.
    const entries = yield* query("read", () => settledAccountCellQuery(db, loan.id, at, undefined, zone));
    const outbound = yield* query("read", () => settledTransferOutboundQuery(db, loan.id, at, undefined, zone));
    const inbound = yield* query("read", () => settledTransferInboundQuery(db, loan.id, at, undefined, zone));
    const outside = yield* query("read", () => settledOutsidePaymentQuery(db, loan.id, at, undefined, zone));
    const moves = yield* query("read", () => settledOutsideMoveQuery(db, loan.id, at, undefined, zone));
    const balance = accountBalance(
        loan,
        [
            ...toCurrencyCells(entries),
            ...outbound.map((row) => toTransferCell(row, false)),
            ...[...inbound, ...outside, ...moves].map((row) => toTransferCell(row, true)),
        ],
        valuation.rates
    );
    const rows = yield* query("read", () => liveLoanPayments(db, loan.id));
    const payments = trackedLoanPayments(rows, loan.initialBalanceDate, calendar);
    return {
        account: loan,
        calendar,
        owed: loanOwed(balance.total, loan.currency),
        payments,
        terms: loanTermsOf(loan, calendar),
        trackedSince: loan.initialBalanceDate,
    } satisfies LoanRead;
});

/** Read helper for `loanStanding`: terms, the live owed balance and its live payments. Null when not a loan. */
export const readLoan = Effect.fn("Loans.read")(function* readLoan(db: Database, loanId: string, now?: Date) {
    const loan = yield* read("read", () => getAccountById(db, loanId));
    if (loan === null || loan.loanTermMonths === null) {
        return null;
    }
    const at = now ?? (yield* DateTime.nowAsDate);
    return yield* loanState(db, loan, at);
});

const stageLoanPayment = Effect.fn("Loans.stagePayment")(function* stageLoanPayment(
    operation: LoanOperation,
    db: Database,
    loan: Account,
    from: Account,
    input: { amount: number; date: Date; note?: string },
    owed: number
) {
    if (!(input.amount > 0)) {
        return yield* new LoansError({ operation, reason: "payment-not-positive" });
    }
    const decimals = decimalsFor(loan.currency);
    const { interest, principal } = splitLoanPayment(owed, loan.interestRate ?? null, input.amount, decimals);
    if (roundMoney(principal + interest, decimals) !== roundMoney(input.amount, decimals)) {
        return yield* new LoansError({ operation, reason: "payment-over-balance" });
    }
    if (!(principal > 0)) {
        return yield* new LoansError({ operation, reason: "payment-not-principal" });
    }
    const transfer: TransferInput = {
        date: input.date,
        exchangeRate: 1,
        exchangeRateType: null,
        fromAccountId: from.id,
        fromAmount: principal,
        fromCurrency: loan.currency,
        note: input.note ?? "",
        toAccountId: loan.id,
        toAmount: principal,
        toCurrency: loan.currency,
        ...(interest > 0 && {
            fees: {
                source: {
                    amount: interest,
                    note: `${LOAN_INTEREST_NOTE} · ${loan.name}`,
                },
            },
        }),
    };
    return yield* stageTransfer(db, transfer).pipe(Effect.mapError(asLoansError(operation)));
});

export interface RecordLoanPaymentInput {
    amount: number;
    date: Date;
    fromAccountId: string;
    loanId: string;
    note?: string;
}

export const recordLoanPaymentInTransaction = Effect.fn("Loans.recordPaymentInTransaction")(
    function* recordLoanPaymentInTransaction(db: Database, input: RecordLoanPaymentInput, now?: Date) {
        const operation: LoanOperation = "record-payment";
        const loan = yield* requireLoan(operation, db, input.loanId);
        if (input.fromAccountId === input.loanId) {
            return yield* new LoansError({ operation, reason: "same-account" });
        }
        const from = yield* read(operation, () => getAccountById(db, input.fromAccountId));
        if (from === null) {
            return yield* new LoansError({ operation, reason: "from-missing" });
        }
        if (from.currency !== loan.currency) {
            return yield* new LoansError({ operation, reason: "currency-mismatch" });
        }
        const state = yield* loanState(db, loan, now ?? (yield* DateTime.nowAsDate));
        const staged = yield* stageLoanPayment(operation, db, loan, from, input, state.owed);
        yield* staged.write.pipe(Effect.mapError(asLoansError(operation)));
        return staged.id;
    }
);

export const recordLoanPayment = Effect.fn("Loans.recordPayment")(function* recordLoanPayment(
    db: Database,
    input: RecordLoanPaymentInput
) {
    return yield* transaction(
        db,
        recordLoanPaymentInTransaction(db, input),
        (cause) => new LoansError({ cause, operation: "record-payment" })
    );
});

export interface LinkExpenseToLoanInput {
    loanId: string;
    transactionId: string;
}

export const linkExpenseToLoan = Effect.fn("Loans.linkExpense")(function* linkExpenseToLoan(
    db: Database,
    input: LinkExpenseToLoanInput
) {
    const operation: LoanOperation = "link-expense";
    return yield* transaction(
        db,
        Effect.gen(function* write() {
            const loan = yield* requireLoan(operation, db, input.loanId);
            const row = yield* read(operation, () => getTransactionById(db, input.transactionId));
            if (row === null || row.deletedAt !== null) {
                return yield* new LoansError({ operation, reason: "transaction-missing" });
            }
            if (row.income) {
                return yield* new LoansError({ operation, reason: "not-expense" });
            }
            if (row.feeForId !== null || row.transferId !== null) {
                return yield* new LoansError({ operation, reason: "fee-row" });
            }
            const fees = yield* query(operation, () =>
                db
                    .select({ id: transactions.id })
                    .from(transactions)
                    .where(and(eq(transactions.feeForId, row.id), isNull(transactions.deletedAt)))
                    .limit(1)
            );
            if (fees.length > 0) {
                return yield* new LoansError({ operation, reason: "has-fee" });
            }
            const split = yield* query(operation, () =>
                db
                    .select({ id: transactionSplits.id })
                    .from(transactionSplits)
                    .where(and(eq(transactionSplits.transactionId, row.id), isNull(transactionSplits.deletedAt)))
                    .limit(1)
            );
            if (split.length > 0) {
                return yield* new LoansError({ operation, reason: "split" });
            }
            if (row.installmentId !== null) {
                return yield* new LoansError({ operation, reason: "installment" });
            }
            const planned = yield* query(operation, () =>
                db
                    .select({ id: installmentPlans.id })
                    .from(installmentPlans)
                    .where(and(eq(installmentPlans.transactionId, row.id), isNull(installmentPlans.deletedAt)))
                    .limit(1)
            );
            if (planned.length > 0) {
                return yield* new LoansError({ operation, reason: "installment" });
            }
            if (row.recurringType !== RECURRING_TYPE.none || row.onceRecurring) {
                return yield* new LoansError({ operation, reason: "recurring" });
            }
            if (row.currency !== loan.currency) {
                return yield* new LoansError({ operation, reason: "currency-mismatch" });
            }
            if (row.accountId === null) {
                return yield* new LoansError({ operation, reason: "no-account" });
            }
            if (row.accountId === loan.id) {
                return yield* new LoansError({ operation, reason: "same-account" });
            }
            const from = yield* read(operation, () => getAccountById(db, row.accountId ?? ""));
            if (from === null) {
                return yield* new LoansError({ operation, reason: "from-missing" });
            }
            if (from.currency !== loan.currency) {
                return yield* new LoansError({ operation, reason: "currency-mismatch" });
            }
            const now = yield* DateTime.nowAsDate;
            const state = yield* loanState(db, loan, now);
            const staged = yield* stageLoanPayment(
                operation,
                db,
                loan,
                from,
                { amount: row.amount, date: row.date, note: row.note },
                state.owed
            );
            yield* tombstone(db, "row", row.id, now).pipe(Effect.mapError(asLoansError(operation)));
            yield* staged.write.pipe(Effect.mapError(asLoansError(operation)));
            // Like a converted card payment, the deleted row keeps the transfer id so it stays out of Recently Deleted
            // and cannot be restored on top of the payment.
            yield* query(operation, () =>
                db
                    .update(transactions)
                    .set({ transferId: staged.id, updatedAt: now })
                    .where(eq(transactions.id, row.id))
            ).pipe(Effect.mapError(asLoansError(operation)));
            return staged.id;
        }),
        (cause) => new LoansError({ cause, operation })
    );
});

export interface UnlinkLoanPaymentInput {
    transferId: string;
}

export const unlinkLoanPayment = Effect.fn("Loans.unlinkPayment")(function* unlinkLoanPayment(
    db: Database,
    input: UnlinkLoanPaymentInput
) {
    const operation: LoanOperation = "unlink-payment";
    return yield* transaction(
        db,
        Effect.gen(function* write() {
            const transfer = yield* read(operation, () => liveTransfer(db, input.transferId));
            if (transfer === null) {
                return yield* new LoansError({ operation, reason: "transfer-missing" });
            }
            const loan = yield* read(operation, () => getAccountById(db, transfer.toAccountId));
            if (loan === null || loan.loanTermMonths === null) {
                return yield* new LoansError({ operation, reason: "not-loan-transfer" });
            }
            const fees = yield* query(operation, () =>
                db
                    .select()
                    .from(transactions)
                    .where(and(eq(transactions.transferId, transfer.id), isNull(transactions.deletedAt)))
            );
            const sourceFee = fees
                .filter((fee) => feeSideOf(transfer, fee) === "source")
                .reduce((sum, fee) => sum + fee.amount, 0);
            const decimals = decimalsFor(transfer.fromCurrency);
            const amount = roundMoney(transfer.fromAmount + sourceFee, decimals);
            const now = yield* DateTime.nowAsDate;
            yield* tombstone(db, "row", transfer.id, now).pipe(Effect.mapError(asLoansError(operation)));
            const id = yield* transactionsRepo
                .createInTransaction(
                    db,
                    {
                        accountId: transfer.fromAccountId,
                        amount,
                        categoryId: null,
                        currency: transfer.fromCurrency,
                        date: transfer.date,
                        details: null,
                        income: false,
                        note: transfer.note,
                        unreviewed: true,
                    },
                    { logoCandidate: false }
                )
                .pipe(Effect.mapError(asLoansError(operation)));
            return id;
        }),
        (cause) => new LoansError({ cause, operation })
    );
});
