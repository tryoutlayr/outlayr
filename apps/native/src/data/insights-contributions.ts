import { countedLedger, readStart } from "@outlayr/money/installments-by-month";
import { utcDayStart } from "@outlayr/money/ledger-zone";
import { valueDatedRowsIn } from "@outlayr/money/valuation";
import { and, gte, isNull, lte } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { categories, transactions } from "@/db/schema";
import type { InsightsContribution } from "@/domain/insights";

import type { SpendDb } from "./budget-spent";
import { loadSchedules } from "./installment-schedules";
import { livePartsQuery, partsByEntryIn } from "./splits-core";
import { NO_VALUATION } from "./valuation-source";
import type { Valuation } from "./valuation-source";

export class InsightsError extends Schema.TaggedError<InsightsError>()("InsightsError", {
    cause: Schema.Defect(),
    currency: Schema.String,
}) {
    override get message(): string {
        return `Loading the contributions valued in ${this.currency} failed`;
    }
}

export type LedgerContribution = InsightsContribution & { id: string };

// FX rounding is shared by all entries in a UTC day, even those before a local window opens.
const utcDayOf = (date: Date) => new Date(utcDayStart(date.getTime()));

// The reactive hook builds this same query itself and the widgets call this async form, so keep them in step.
export const loadContributionLedger = Effect.fn("Insights.loadContributionLedger")(function* loadContributionLedger(
    db: SpendDb,
    now: Date,
    valuation: Valuation = NO_VALUATION,
    since?: Date
) {
    const from = since && utcDayOf(since);
    const schedules = yield* loadSchedules(db);
    const [rows, categoryRows, partRows] = yield* Effect.all(
        [
            Effect.tryPromise({
                catch: (cause) => new InsightsError({ cause, currency: valuation.displayCurrency }),
                try: () =>
                    db
                        .select({
                            amount: transactions.amount,
                            amountUsd: transactions.amountUsd,
                            categoryId: transactions.categoryId,
                            currency: transactions.currency,
                            date: transactions.date,
                            exchangeRate: transactions.exchangeRate,
                            exchangeRateType: transactions.exchangeRateType,
                            id: transactions.id,
                            income: transactions.income,
                        })
                        .from(transactions)
                        .where(
                            and(
                                isNull(transactions.deletedAt),
                                lte(transactions.date, now),
                                from && gte(transactions.date, readStart(from, schedules))
                            )
                        ),
            }),
            Effect.tryPromise({
                catch: (cause) => new InsightsError({ cause, currency: valuation.displayCurrency }),
                try: () =>
                    db
                        .select({ deletedAt: categories.deletedAt, id: categories.id, parentId: categories.parentId })
                        .from(categories),
            }),
            Effect.tryPromise({
                catch: (cause) => new InsightsError({ cause, currency: valuation.displayCurrency }),
                try: () => livePartsQuery(db),
            }),
        ],
        { concurrency: "unbounded" }
    );

    const parents = new Map(categoryRows.map((row) => [row.id, row.parentId]));
    const liveCategories = new Set(categoryRows.filter((row) => row.deletedAt === null).map((row) => row.id));
    const parts = partsByEntryIn(partRows, liveCategories);
    const valued = valueDatedRowsIn(rows, valuation.displayCurrency, valuation.rates);
    const wholeById = new Map<string, number>();
    for (const [index, row] of rows.entries()) {
        const value = valued[index] ?? null;
        if (value !== null) {
            wholeById.set(row.id, value);
        }
    }

    const counted = countedLedger(
        rows,
        { now, since: from },
        { parts, schedules, values: schedules.size === 0 ? valued : undefined },
        valuation.displayCurrency,
        valuation.rates
    );
    const contributionOf = (row: Omit<LedgerContribution, "parentId">): LedgerContribution => ({
        amount: row.amount,
        categoryId: row.categoryId,
        date: row.date,
        id: row.id,
        income: row.income,
        parentId: row.categoryId ? (parents.get(row.categoryId) ?? null) : null,
        unvalued: row.unvalued,
    });

    return {
        entries: counted.entries.map(contributionOf),
        /** Every row read, whole and on the day it was logged: what the Log and its widgets show. */
        logged: rows.map((row, index) =>
            contributionOf({ ...row, amount: valued[index] ?? 0, unvalued: (valued[index] ?? null) === null })
        ),
        rows: counted.byCategory.map(contributionOf),
        wholeById,
    };
});

export const loadContributions = Effect.fn("Insights.loadContributions")(function* loadContributions(
    db: SpendDb,
    now: Date,
    valuation: Valuation = NO_VALUATION
) {
    return (yield* loadContributionLedger(db, now, valuation)).rows;
});
