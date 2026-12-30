import { and, desc, getTableColumns, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { Database } from "@/db/client";
import { categories, installmentPlans, transactions, transfers } from "@/db/schema";
import type { OriPlanLedger, SavedOriItem } from "@/domain/ori-plan";

import { Meta } from "./app-meta-core";
import { kept } from "./deletion-plan";
import type { PendingDeletes } from "./deletion-plan";
import { takesOthers } from "./entry-ownership";
import { readOriMoney } from "./ori-money-ledger";
import { readOriSettings } from "./ori-settings";
import { livePartsQuery, partsByEntryIn } from "./splits-core";

/** Two saved in the same instant come in the order they were written. */
const newestFirst = (table: typeof transactions | typeof transfers) => [desc(table.date), desc(sql`rowid`)];

/**
 * Read once, when a plan arrives, so its rows stay put while they are checked. Fees, the loans behind a shared expense
 * and late charges on an order are left out: each goes with the entry it belongs to.
 */
export function readOriPlanLedger(db: Database, now: Date, pending: PendingDeletes): OriPlanLedger {
    const ledgerCurrency = Meta.getSync(db, "currency");
    const shared = db
        .select({ id: transfers.splitForId })
        .from(transfers)
        .where(and(isNotNull(transfers.splitForId), isNull(transfers.deletedAt)))
        .all();
    const financed = db
        .select({ id: installmentPlans.transactionId })
        .from(installmentPlans)
        .where(isNull(installmentPlans.deletedAt))
        .all();
    const owed = new Set([...shared, ...financed].map(({ id }) => id));
    const entries = db
        .select({
            accountId: transactions.accountId,
            amount: transactions.amount,
            categoryId: transactions.categoryId,
            currency: transactions.currency,
            date: transactions.date,
            details: transactions.details,
            id: transactions.id,
            income: transactions.income,
            note: transactions.note,
        })
        .from(transactions)
        .where(
            and(
                isNull(transactions.deletedAt),
                isNull(transactions.feeForId),
                isNull(transactions.transferId),
                isNull(transactions.installmentId),
                lte(transactions.date, now),
                kept("transactions", pending)
            )
        )
        .orderBy(...newestFirst(transactions))
        .all()
        .map((row): SavedOriItem => ({
            ...row,
            currency: row.currency ?? ledgerCurrency,
            kind: "entry",
            owed: owed.has(row.id),
        }));
    const fees = alias(transactions, "fees");
    const charged = new Set(
        db
            .select({ id: fees.transferId })
            .from(fees)
            .where(and(isNotNull(fees.transferId), isNull(fees.deletedAt)))
            .all()
            .map(({ id }) => id)
    );
    const moves = db
        .select()
        .from(transfers)
        .where(
            and(
                isNull(transfers.deletedAt),
                isNull(transfers.splitForId),
                lte(transfers.date, now),
                kept("transfers", pending)
            )
        )
        .orderBy(...newestFirst(transfers))
        .all()
        .map((row): SavedOriItem => ({
            amount: row.fromAmount,
            currency: row.fromCurrency,
            date: row.date,
            fromAccountId: row.fromAccountId,
            id: row.id,
            kind: "transfer",
            note: row.note,
            plain:
                row.fromCurrency === row.toCurrency &&
                row.fromAmount === row.toAmount &&
                row.installmentPlanId === null &&
                !charged.has(row.id),
            toAccountId: row.toAccountId,
        }));
    const categoriesById = new Map(
        db
            .select(getTableColumns(categories))
            .from(categories)
            .where(isNull(categories.deletedAt))
            .all()
            .map((row) => [row.id, row])
    );
    const presets = [...categoriesById.values()].flatMap(({ income, preset }) =>
        preset === null ? [] : [{ income, name: preset }]
    );
    return {
        ...readOriMoney(db, now),
        categoriesById,
        deletesOthers: (id) => takesOthers(db, "row", id),
        items: [...entries, ...moves].sort((a, b) => b.date.getTime() - a.date.getTime()),
        parts: partsByEntryIn(livePartsQuery(db).all(), categoriesById),
        presets,
        settings: readOriSettings(db),
    };
}
