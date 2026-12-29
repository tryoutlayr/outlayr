import { eq, inArray } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import {
    accounts,
    budgetPlans,
    budgets,
    categories,
    installmentAllocations,
    installmentPlans,
    installments,
    mainBudget,
    outsideMoves,
    outsidePayments,
    transactionAttachments,
    transactionPhotos,
    transactionSplits,
    transactions,
    transfers,
} from "@/db/schema";

import { eraseLedger } from "./erase-core";
import { ledgerOn, settle, sharedPhones } from "./shared-ledger-phones";
import type { Phone } from "./shared-ledger-phones";
import { restoreStamp } from "./sync-engine-core";
import { enqueueAllForSync } from "./sync-outbox-core";

const AT = new Date("2026-03-04T10:00:00.000Z");

async function fill(db: Database) {
    const stamp = { updatedAt: AT };
    const money = { date: AT, day: AT, month: AT, ...stamp };
    await db.insert(categories).values({ id: "home", income: false, name: "Home", ...stamp });
    await db.insert(accounts).values([
        { checkedAt: AT, currency: "USD", dateCreated: AT, id: "bank", initialBalanceDate: AT, name: "Bank", ...stamp },
        {
            currency: "USD",
            dateCreated: AT,
            id: "loan",
            initialBalanceDate: AT,
            kind: "liability",
            name: "Loan",
            ...stamp,
        },
    ]);
    await db.insert(transactions).values([
        { accountId: "bank", amount: 900, id: "rent", income: false, note: "Rent", ...money },
        { accountId: "bank", amount: 40, id: "food", income: false, note: "Food", ...money },
        { accountId: "bank", amount: 5, deletedAt: AT, id: "gone", income: false, note: "Deleted", ...money },
    ]);
    await db.insert(transactionSplits).values({ amount: 10, id: "split", transactionId: "food", ...stamp });
    await db.insert(transactionPhotos).values({ id: "photo", imageKey: "photo-key", transactionId: "food", ...stamp });
    await db
        .insert(transactionAttachments)
        .values({ id: "file", imageKey: "file-key", name: "Bill", transactionId: "food", ...stamp });
    const between = { dateCreated: AT, fromAccountId: "bank", fromCurrency: "USD", toCurrency: "USD", ...money };
    await db.insert(transfers).values([
        { ...between, fromAmount: 50, id: "move", toAccountId: "loan", toAmount: 50 },
        { ...between, fromAmount: 20, id: "share", splitForId: "food", toAccountId: "loan", toAmount: 20 },
    ]);
    await db
        .insert(installmentPlans)
        .values({ accountId: "loan", dateCreated: AT, id: "plan", transactionId: "rent", ...stamp });
    await db
        .insert(installments)
        .values({ amount: 450, dueDate: AT, id: "first", planId: "plan", sequence: 1, ...stamp });
    await db.insert(outsidePayments).values({ amount: 100, date: AT, id: "cash", planId: "plan", ...stamp });
    await db.insert(installmentAllocations).values({
        amount: 50,
        dateCreated: AT,
        id: "alloc",
        planId: "plan",
        transferId: "move",
        ...stamp,
    });
    await db.insert(outsideMoves).values({ accountId: "loan", amount: 7, date: AT, id: "outside", ...stamp });
    await db.insert(budgets).values([
        { amount: 300, id: "groceries", name: "Groceries", type: 3, ...stamp },
        { amount: 80, id: "fun", name: "Fun", type: 3, ...stamp },
    ]);
    await db.insert(mainBudget).values({ amount: 2000, id: "main", type: 3, ...stamp });
    await db.insert(budgetPlans).values({ amount: 120, categoryId: "home", id: "january", month: 202_703, ...stamp });
}

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

describe("a member's erase of a shared ledger", () => {
    let owner: Phone;
    let member: Phone;

    const erase = (phone: Phone, scope: "everything" | "transactions" = "everything") =>
        Effect.runPromise(eraseLedger(phone.db, scope));

    const settled = () => settle(owner, member);

    beforeEach(async () => {
        ({ member, owner } = await sharedPhones((phone) => fill(phone.db)));
    });

    it.each([[["transactions"]], [["everything"]], [["transactions", "everything"]]] as const)(
        "leaves %s as the owner had it, on both phones",
        async (scopes) => {
            const before = await ledgerOn(owner);
            for (const scope of scopes) {
                await erase(member, scope);
            }

            await expect(settled()).resolves.toStrictEqual(before);
        }
    );

    it("covers an erase that takes several pushes, one of them sent twice", async () => {
        const entry = { amount: 1, date: AT, day: AT, income: false, month: AT, updatedAt: AT };
        for (let from = 0; from < 600; from += 50) {
            await owner.db
                .insert(transactions)
                .values(Array.from({ length: 50 }, (_, index) => ({ ...entry, id: `entry-${from + index}` })));
        }
        await owner.sync();
        await member.sync();
        const before = await ledgerOn(owner);
        await erase(member);
        member.loseAnswer();
        await expect(member.sync()).rejects.toThrow();

        await expect(settled()).resolves.toStrictEqual(before);
    });

    it("keeps what the owner changed before the erase arrived", async () => {
        await erase(member);
        await owner.db
            .update(budgets)
            .set({ amount: 350, updatedAt: later(-5) })
            .where(eq(budgets.id, "groceries"));
        await owner.db
            .update(transactions)
            .set({ note: "Market", updatedAt: later(5) })
            .where(eq(transactions.id, "food"));
        await owner.db
            .update(transactions)
            .set({ deletedAt: later(-5), updatedAt: later(-5) })
            .where(eq(transactions.id, "rent"));
        const before = await ledgerOn(owner);
        await owner.sync();

        await expect(settled()).resolves.toStrictEqual(before);
    });

    it("lets both people go on editing and deleting the rows it handed back", async () => {
        await erase(member);
        await settled();

        await member.db
            .update(budgets)
            .set({ amount: 310, updatedAt: later(1) })
            .where(eq(budgets.id, "groceries"));
        await member.db
            .update(transactions)
            .set({ note: "Lunch", updatedAt: later(1) })
            .where(eq(transactions.id, "food"));
        await owner.db.update(transactionSplits).set({ amount: 12, updatedAt: later(1) });
        await owner.db.update(transfers).set({ note: "Card", updatedAt: later(1) });
        // The owner's clock runs behind the erase, or the delete waited on a phone that was offline.
        await owner.db
            .update(transactions)
            .set({ deletedAt: later(-60), updatedAt: later(-60) })
            .where(eq(transactions.id, "rent"));
        await member.db
            .update(budgets)
            .set({ deletedAt: later(1), updatedAt: later(1) })
            .where(eq(budgets.id, "fun"));

        const ledger = await settled();
        expect(ledger.budgets).toMatchObject([
            { deletedAt: expect.any(Date), id: "fun" },
            { amount: 310, deletedAt: null, id: "groceries" },
        ]);
        expect(ledger.transactions).toMatchObject([
            { deletedAt: null, id: "food", note: "Lunch" },
            { id: "gone" },
            { deletedAt: expect.any(Date), id: "rent", note: "Rent" },
        ]);
        expect(ledger.transactionSplits).toMatchObject([{ amount: 12 }]);
        expect(ledger.transfers).toMatchObject([{ note: "Card" }, { note: "Card" }]);
    });

    it("keeps an owner's unsent edit over an older one the member makes afterwards", async () => {
        await erase(member);
        await member.sync();
        await owner.db
            .update(transactions)
            .set({ note: "Owner", updatedAt: later(2) })
            .where(eq(transactions.id, "food"));
        await owner.db
            .update(accounts)
            .set({ name: "Savings", updatedAt: later(2) })
            .where(eq(accounts.id, "bank"));
        await member.db
            .update(transactions)
            .set({ note: "Member", updatedAt: later(1) })
            .where(eq(transactions.id, "food"));
        await member.db
            .update(accounts)
            .set({ name: "Checking", updatedAt: later(1) })
            .where(eq(accounts.id, "bank"));

        const ledger = await settled();
        expect(ledger.transactions?.[0]).toMatchObject({ id: "food", note: "Owner" });
        expect(ledger.accounts?.[0]).toMatchObject({ id: "bank", name: "Savings" });
    });

    it("carries the owner's delete and restore from a clock behind the erase", async () => {
        await erase(member);
        await settled();
        const rent = eq(transactions.id, "rent");
        await owner.db
            .update(transactions)
            .set({ deletedAt: later(-60), updatedAt: later(-60) })
            .where(rent);
        expect((await settled()).transactions?.[2]).toMatchObject({ deletedAt: expect.any(Date), id: "rent" });

        const at = later(-59);
        await owner.db.update(transactions).set({ deletedAt: null, restoredAt: at, updatedAt: at }).where(rent);
        expect((await settled()).transactions?.[2]).toMatchObject({ deletedAt: null, id: "rent" });
    });

    it("keeps the owner's copy of a charge both phones logged before either sent it", async () => {
        const charge = { amount: 9, date: AT, day: AT, id: "charge", income: false, month: AT, updatedAt: AT };
        await owner.db.insert(transactions).values(charge);
        await member.db.insert(transactions).values(charge);
        await erase(member);
        await member.sync();
        await owner.sync();

        expect((await ledgerOn(owner)).transactions?.[0]).toMatchObject({ amount: 9, deletedAt: null, id: "charge" });
    });

    it("covers a ledger left with only balance adjustments and budgets", async () => {
        const gone = { deletedAt: later(-1), updatedAt: later(-1) };
        await owner.db.update(transactions).set(gone);
        await owner.db.update(transfers).set(gone);
        await owner.db.update(installments).set(gone);
        const before = await settled();
        await erase(member);

        await expect(settled()).resolves.toStrictEqual(before);
    });

    it("keeps an owner's restore over an edit the member made without seeing it", async () => {
        await erase(member);
        await settled();
        const rent = eq(transactions.id, "rent");
        await owner.db
            .update(transactions)
            .set({ deletedAt: later(1), updatedAt: later(1) })
            .where(rent);
        await owner.sync();
        const back = { amount: 950, deletedAt: null, restoredAt: later(2), updatedAt: later(2) };
        await owner.db.update(transactions).set(back).where(rent);
        await owner.sync();
        await member.db
            .update(transactions)
            .set({ amount: 1, updatedAt: later(3) })
            .where(rent);

        expect((await settled()).transactions?.[2]).toMatchObject({ amount: 950, deletedAt: null, id: "rent" });
    });

    it("lets the owner edit a plan the member edited after two erases", async () => {
        await erase(member);
        await settled();
        await new Promise((resolve) => {
            setTimeout(resolve, 5);
        });
        await erase(member, "transactions");
        await settled();
        await member.db.update(budgetPlans).set({ amount: 130, updatedAt: later(1) });
        await settled();
        await owner.db.update(budgetPlans).set({ amount: 140, updatedAt: later(2) });

        expect((await settled()).budgetPlans?.[0]).toMatchObject({ amount: 140 });
        const [plan] = await owner.db.select().from(budgetPlans);
        expect(plan).toMatchObject({ restoredAt: null });
    });

    it("gives the owner a member's restore with the time it happened", async () => {
        await erase(member);
        await settled();
        const rent = eq(transactions.id, "rent");
        await owner.db
            .update(transactions)
            .set({ deletedAt: later(1), updatedAt: later(1) })
            .where(rent);
        await settled();
        const at = later(5);
        for (const dead of await member.db.select().from(transactions).where(rent)) {
            await member.db
                .update(transactions)
                .set({ deletedAt: null, restoredAt: restoreStamp(dead, at), updatedAt: at })
                .where(rent);
        }
        await settled();

        const [restored] = await owner.db.select().from(transactions).where(rent);
        expect(restored).toMatchObject({ deletedAt: null, restoredAt: at });
    });

    it("does not touch a member's own deletes, however many share one instant", async () => {
        const entry = { amount: 3, date: AT, day: AT, income: false, month: AT, updatedAt: AT };
        const ids = ["coffee", "tea"];
        await member.db.insert(transactions).values(ids.map((id) => ({ ...entry, id })));
        await settled();
        const at = later(0);
        const gone = { deletedAt: at, updatedAt: at };
        await member.db.update(transactions).set(gone).where(inArray(transactions.id, ids));
        await member.db.update(transactionSplits).set(gone);
        await member.db.update(budgets).set(gone);

        const ledger = await settled();
        expect(ledger.transactions?.filter((row) => row.deletedAt === null)).toMatchObject([
            { id: "food" },
            { id: "rent" },
        ]);
        expect(ledger.transactionSplits).toMatchObject([gone]);
        expect(ledger.budgets).toMatchObject([gone, gone]);
    });

    it("takes the owner's erase, even when the member's phone sends its whole copy back", async () => {
        await erase(owner);
        const erased = await ledgerOn(owner);
        await owner.sync();
        await member.sync();
        await Effect.runPromise(enqueueAllForSync(member.db));

        await expect(settled()).resolves.toStrictEqual(erased);
    });
});
