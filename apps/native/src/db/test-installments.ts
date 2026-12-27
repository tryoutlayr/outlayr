import type { SpendDb } from "@/data/budget-spent";

import { accounts, installmentPlans, installments, transactions } from "./schema";

/** A 300 EUR laptop worth $330 the day it was bought, in equal installments due on `dues`. */
export async function buyLaptop(db: SpendDb, boughtOn: Date, dues: readonly Date[]): Promise<void> {
    const stamps = { dateCreated: boughtOn, updatedAt: boughtOn };
    await db
        .insert(accounts)
        .values({ ...stamps, currency: "EUR", id: "store", initialBalanceDate: boughtOn, name: "Store" });
    await db.insert(transactions).values({
        amount: 300,
        amountUsd: 330,
        categoryId: "tech",
        currency: "EUR",
        date: boughtOn,
        day: boughtOn,
        id: "laptop",
        income: false,
        month: boughtOn,
        note: "Laptop",
        updatedAt: boughtOn,
    });
    await db.insert(installmentPlans).values({ ...stamps, accountId: "store", id: "plan", transactionId: "laptop" });
    await db.insert(installments).values(
        dues.map((dueDate, index) => ({
            amount: 300 / dues.length,
            dueDate,
            id: `due-${index}`,
            planId: "plan",
            sequence: index + 1,
            updatedAt: boughtOn,
        }))
    );
}
