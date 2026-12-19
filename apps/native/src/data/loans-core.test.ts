import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { and, eq, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import { transactions, transfers } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";

import { settledBalanceAt } from "./accounts";
import { accountsRepo, getAccountById } from "./accounts-core";
import { linkExpenseToLoan, LoansError, readLoan, recordLoanPayment, unlinkLoanPayment } from "./loans-core";
import { deletedTransactionsQuery, getTransactionById, transactionsRepo } from "./transactions-core";
import { transfersRepo } from "./transfers-core";

const SEP_20 = new Date("2026-09-20T12:00:00.000Z");
const OCT_2 = new Date("2026-10-02T12:00:00.000Z");
const NOW = new Date("2026-12-31T12:00:00.000Z");
const rates = buildRateTable([]);

async function balanceOf(db: Database, id: string): Promise<number> {
    const account = getAccountById(db, id);
    if (account === null) {
        throw new Error(`No account ${id}`);
    }
    return (await Effect.runPromise(settledBalanceAt(db, account, { displayCurrency: "USD", rates }, NOW))).value;
}

async function setup(db: Database) {
    const bank = await Effect.runPromise(
        accountsRepo.create(db, { currency: "USD", initialBalance: 1000, name: "Banesco" })
    );
    const loan = await Effect.runPromise(
        accountsRepo.create(db, {
            currency: "USD",
            initialBalance: -11_953.18,
            initialBalanceDate: SEP_20,
            interestRate: 0.12,
            kind: "liability",
            loanAutopay: false,
            loanFirstDue: new Date("2026-10-15T12:00:00.000Z"),
            loanFromAccountId: bank,
            loanLender: "Banesco",
            loanPayment: 320,
            loanPrincipal: 12_000,
            loanTermMonths: 60,
            name: "Car loan",
            paymentDay: 15,
        })
    );
    return { bank, loan };
}

function liveTransfers(db: Database, loanId: string) {
    return db
        .select()
        .from(transfers)
        .where(and(eq(transfers.toAccountId, loanId), isNull(transfers.deletedAt)))
        .all();
}

describe("recordLoanPayment", () => {
    it("splits the payment into a principal transfer and a source-side interest fee", async () => {
        const db = transactionalDatabase();
        const { bank, loan } = await setup(db);

        const id = await Effect.runPromise(
            recordLoanPayment(db, {
                amount: 320,
                date: OCT_2,
                fromAccountId: bank,
                loanId: loan,
                note: "Cuota 1",
            })
        );

        const transfer = await Effect.runPromise(transfersRepo.getById(db, id));
        expect(transfer).toMatchObject({
            fromAccountId: bank,
            fromAmount: 200.47,
            fromCurrency: "USD",
            note: "Cuota 1",
            toAccountId: loan,
            toAmount: 200.47,
            toCurrency: "USD",
        });
        const fees = await db.select().from(transactions).where(eq(transactions.transferId, id)).all();
        expect(fees).toHaveLength(1);
        expect(fees[0]).toMatchObject({
            accountId: bank,
            amount: 119.53,
            categoryId: null,
            income: false,
            note: "Interest · Car loan",
        });
        await expect(balanceOf(db, bank)).resolves.toBe(680);
        await expect(balanceOf(db, loan)).resolves.toBeCloseTo(-11_752.71, 6);

        const read = await Effect.runPromise(readLoan(db, loan, NOW));
        expect(read).toMatchObject({
            owed: 11_752.71,
            payments: [{ amount: 200.47, date: OCT_2, id }],
            terms: {
                annualRate: 0.12,
                payment: 320,
                paymentDay: 15,
                principal: 12_000,
                termMonths: 60,
            },
        });
    });

    it("rejects a payment larger than the balance plus interest instead of keeping the extra", async () => {
        const db = transactionalDatabase();
        const { bank } = await setup(db);
        const loan = await Effect.runPromise(
            accountsRepo.create(db, {
                currency: "USD",
                initialBalance: -100,
                initialBalanceDate: SEP_20,
                interestRate: 0.12,
                kind: "liability",
                loanTermMonths: 12,
                name: "Small loan",
            })
        );
        const failure = await Effect.runPromise(
            Effect.flip(
                recordLoanPayment(db, {
                    amount: 120,
                    date: OCT_2,
                    fromAccountId: bank,
                    loanId: loan,
                })
            )
        );
        expect(failure).toBeInstanceOf(LoansError);
        expect(failure).toMatchObject({ _tag: "LoansError", reason: "payment-over-balance" });
        expect(liveTransfers(db, loan)).toStrictEqual([]);
        await expect(balanceOf(db, bank)).resolves.toBe(1000);
        await expect(balanceOf(db, loan)).resolves.toBe(-100);
    });
});

describe("linkExpenseToLoan and unlinkLoanPayment", () => {
    it("round-trips both balances and replaces the expense with a transfer and its fee", async () => {
        const db = transactionalDatabase();
        const { bank, loan } = await setup(db);
        const expenseId = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: bank,
                amount: 320,
                categoryId: null,
                currency: "USD",
                date: OCT_2,
                details: null,
                income: false,
                note: "Car payment",
            })
        );
        await expect(balanceOf(db, bank)).resolves.toBe(680);
        await expect(balanceOf(db, loan)).resolves.toBeCloseTo(-11_953.18, 6);

        const transferId = await Effect.runPromise(linkExpenseToLoan(db, { loanId: loan, transactionId: expenseId }));

        expect(getTransactionById(db, expenseId)?.deletedAt).not.toBeNull();
        const transfer = await Effect.runPromise(transfersRepo.getById(db, transferId));
        expect(transfer).toMatchObject({
            date: OCT_2,
            fromAmount: 200.47,
            fromAccountId: bank,
            note: "Car payment",
            toAccountId: loan,
            toAmount: 200.47,
        });
        const [fee] = await db
            .select()
            .from(transactions)
            .where(and(eq(transactions.transferId, transferId), isNull(transactions.deletedAt)))
            .all();
        expect(fee).toMatchObject({ amount: 119.53, note: "Interest · Car loan" });
        await expect(balanceOf(db, bank)).resolves.toBe(680);
        await expect(balanceOf(db, loan)).resolves.toBeCloseTo(-11_752.71, 6);

        expect(getTransactionById(db, expenseId)?.transferId).toBe(transferId);
        expect((await deletedTransactionsQuery(db)).map((row) => row.id)).not.toContain(expenseId);
        await Effect.runPromise(transactionsRepo.restore(db, expenseId, new Date("2026-10-03T12:00:00.000Z")));
        expect(getTransactionById(db, expenseId)?.deletedAt).not.toBeNull();

        const newExpenseId = await Effect.runPromise(unlinkLoanPayment(db, { transferId }));

        expect((await Effect.runPromise(transfersRepo.getById(db, transferId)))?.deletedAt).not.toBeNull();
        expect(getTransactionById(db, fee?.id ?? "")?.deletedAt).not.toBeNull();
        expect(getTransactionById(db, newExpenseId)).toMatchObject({
            accountId: bank,
            amount: 320,
            categoryId: null,
            currency: "USD",
            date: OCT_2,
            deletedAt: null,
            income: false,
            note: "Car payment",
            unreviewed: true,
        });
        await expect(balanceOf(db, bank)).resolves.toBe(680);
        await expect(balanceOf(db, loan)).resolves.toBeCloseTo(-11_953.18, 6);
        expect(liveTransfers(db, loan)).toStrictEqual([]);
    });

    it("refuses income, recurring charges and another currency without writing", async () => {
        const db = transactionalDatabase();
        const { bank, loan } = await setup(db);
        const ves = await Effect.runPromise(
            accountsRepo.create(db, { currency: "VES", initialBalance: 100, name: "Bolivares" })
        );
        const incomeId = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: bank,
                amount: 50,
                categoryId: null,
                currency: "USD",
                date: OCT_2,
                details: null,
                income: true,
                note: "Refund",
            })
        );
        const recurringId = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: bank,
                amount: 50,
                categoryId: null,
                currency: "USD",
                date: OCT_2,
                details: null,
                income: false,
                note: "Subscription",
                onceRecurring: true,
                recurringType: RECURRING_TYPE.monthly,
            })
        );
        const foreignId = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: ves,
                amount: 50,
                categoryId: null,
                currency: "VES",
                date: OCT_2,
                details: null,
                income: false,
                note: "Carro",
            })
        );
        const bankBefore = await balanceOf(db, bank);
        const loanBefore = await balanceOf(db, loan);

        for (const [transactionId, reason] of [
            [incomeId, "not-expense"],
            [recurringId, "recurring"],
            [foreignId, "currency-mismatch"],
        ] as const) {
            const failure = await Effect.runPromise(
                Effect.flip(linkExpenseToLoan(db, { loanId: loan, transactionId }))
            );
            expect(failure).toBeInstanceOf(LoansError);
            expect(failure).toMatchObject({ _tag: "LoansError", reason });
        }

        expect(getTransactionById(db, incomeId)?.deletedAt).toBeNull();
        expect(getTransactionById(db, recurringId)?.deletedAt).toBeNull();
        expect(getTransactionById(db, foreignId)?.deletedAt).toBeNull();
        expect(liveTransfers(db, loan)).toStrictEqual([]);
        await expect(balanceOf(db, bank)).resolves.toBe(bankBefore);
        await expect(balanceOf(db, loan)).resolves.toBe(loanBefore);
    });

    it("refuses a purchase that carries a live card fee", async () => {
        const db = transactionalDatabase();
        const { bank, loan } = await setup(db);
        const purchaseId = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: bank,
                amount: 320,
                categoryId: null,
                currency: "USD",
                date: OCT_2,
                details: null,
                fee: { amount: 5, categoryId: null, currency: "USD", note: "Fee · Car payment", rate: null },
                income: false,
                note: "Car payment",
            })
        );
        const bankBefore = await balanceOf(db, bank);
        const loanBefore = await balanceOf(db, loan);

        const failure = await Effect.runPromise(
            Effect.flip(linkExpenseToLoan(db, { loanId: loan, transactionId: purchaseId }))
        );
        expect(failure).toBeInstanceOf(LoansError);
        expect(failure).toMatchObject({ _tag: "LoansError", reason: "has-fee" });
        expect(getTransactionById(db, purchaseId)?.deletedAt).toBeNull();
        expect(liveTransfers(db, loan)).toStrictEqual([]);
        await expect(balanceOf(db, bank)).resolves.toBe(bankBefore);
        await expect(balanceOf(db, loan)).resolves.toBe(loanBefore);
    });
});
