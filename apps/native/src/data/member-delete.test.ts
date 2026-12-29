import { and, eq, inArray, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import {
    accounts,
    categories,
    installmentAllocations,
    installmentPlans,
    installments,
    outbox,
    outsidePayments,
    savingsGoals,
    tags,
    transactionAttachments,
    transactionSplits,
    transactions,
    transactionTags,
    transfers,
} from "@/db/schema";

import { photoKeyFor } from "../../../../packages/backend/confect/lib/photoKeys";
import { authenticatedAs } from "../../../../packages/backend/confect/test.helpers";
import { api } from "../../../../packages/backend/convex/_generated/api";
import { accountsRepo } from "./accounts-core";
import { categoriesRepo } from "./categories-core";
import { takesOthers } from "./entry-ownership";
import type { OwnedDeletion } from "./entry-ownership";
import { installmentsRepo } from "./installments-core";
import { linkExpenseToLoan, unlinkLoanPayment } from "./loans-core";
import { backfillAllRecurring } from "./recurrence-backfill";
import { HOME, ledgerOn, settle, sharedPhones } from "./shared-ledger-phones";
import type { Phone } from "./shared-ledger-phones";
import { transactionsRepo } from "./transactions-core";
import { transfersRepo } from "./transfers-core";

vi.mock("@/lib/joined-profiles", () => ({ activeLedgerIsJoined: () => true, subscribeJoinedProfiles: () => () => {} }));

const AT = new Date("2026-03-04T10:00:00.000Z");
const run = Effect.runPromise;

const stamp = { updatedAt: AT };
const money = { date: AT, day: AT, month: AT, ...stamp };

const entry = (id: string, more: Partial<typeof transactions.$inferInsert> = {}) => ({
    accountId: "bank",
    amount: 40,
    categoryId: "home",
    currency: "USD",
    id,
    income: false,
    note: id,
    ...money,
    ...more,
});

const move = (id: string, more: Partial<typeof transfers.$inferInsert> = {}) => ({
    dateCreated: AT,
    fromAccountId: "bank",
    fromAmount: 50,
    fromCurrency: "USD",
    id,
    toAccountId: "card",
    toAmount: 50,
    toCurrency: "USD",
    ...money,
    ...more,
});

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** An entry with everything an entry can carry, a transfer with its fee, and a purchase half paid. */
async function fill({ account, db }: Phone) {
    await db.insert(categories).values([
        { id: "home", income: false, name: "Home", ...stamp },
        { id: "trips", income: false, name: "Trips", ...stamp },
    ]);
    const held = { currency: "USD", dateCreated: AT, initialBalanceDate: AT, ...stamp };
    await db.insert(accounts).values([
        { checkedAt: AT, id: "bank", name: "Bank", ...held },
        { id: "card", kind: "liability", name: "Card", ...held },
        { id: "ana", kind: "person", name: "Ana", ...held },
    ]);
    await db.insert(savingsGoals).values({
        accountId: "card",
        currency: "USD",
        dateCreated: AT,
        id: "goal",
        name: "Goal",
        targetAmount: 10,
        targetDate: AT,
        ...stamp,
    });
    await db
        .insert(transactions)
        .values([
            entry("dinner", { imageKey: photoKeyFor(account.userId, "dinner.jpg") }),
            entry("dinner-fee", { amount: 2, feeForId: "dinner" }),
            entry("tv", { accountId: "card", amount: 900 }),
            entry("late", { accountId: "card", amount: 5, installmentId: "second" }),
            entry("move-fee", { amount: 1, transferId: "move" }),
        ]);
    await db.insert(tags).values({ id: "tag", name: "Fun", ...stamp });
    await db.insert(transactionTags).values({ id: "link", tagId: "tag", transactionId: "dinner", ...stamp });
    await db.insert(transactionSplits).values({ amount: 10, id: "split", transactionId: "dinner", ...stamp });
    await db.insert(transactionAttachments).values({
        id: "file",
        imageKey: photoKeyFor(account.userId, "bill.jpg"),
        name: "Bill",
        transactionId: "dinner",
        ...stamp,
    });
    await db
        .insert(transfers)
        .values([
            move("move"),
            move("share", { splitForId: "dinner", toAccountId: "ana" }),
            move("paid", { installmentPlanId: "plan" }),
        ]);
    await db.insert(installmentPlans).values({
        accountId: "card",
        dateCreated: AT,
        id: "plan",
        transactionId: "tv",
        ...stamp,
    });
    await db.insert(installments).values([
        { amount: 450, dueDate: AT, id: "first", planId: "plan", sequence: 1, ...stamp },
        { amount: 450, dueDate: AT, id: "second", planId: "plan", sequence: 2, ...stamp },
    ]);
    await db.insert(outsidePayments).values({ amount: 100, date: AT, id: "cash", planId: "plan", ...stamp });
    await db.insert(installmentAllocations).values({
        amount: 50,
        dateCreated: AT,
        id: "alloc",
        planId: "plan",
        transferId: "paid",
        ...stamp,
    });
}

// What a phone runs from a build that still offers Delete on every entry.
const remove = ({ db }: Phone, id: string) => run(transactionsRepo.remove(db, id));

const liveIds = async (db: Database, table: typeof transactions | typeof transfers) =>
    (await db.select({ id: table.id }).from(table).where(isNull(table.deletedAt)).orderBy(table.id)).map(
        ({ id }) => id
    );

describe("a member's delete in a shared profile", () => {
    let owner: Phone;
    let member: Phone;
    let server: Awaited<ReturnType<typeof sharedPhones>>["server"];

    const settled = () => settle(owner, member);

    /** Sends only these queued rows, as when a push is cut between them and the rest. */
    async function sendFirst(phone: Phone, ids: readonly string[]) {
        const queued = await phone.db.select().from(outbox);
        const held = queued.filter((row) => !ids.includes(row.localId));
        await phone.db.delete(outbox).where(
            inArray(
                outbox.seq,
                held.map((row) => row.seq)
            )
        );
        await phone.push();
        await phone.db.insert(outbox).values(held);
    }

    beforeEach(async () => {
        ({ member, owner, server } = await sharedPhones(fill));
    });

    it("takes the entries the member added and keeps everyone else's", async () => {
        await member.db.insert(transactions).values([entry("mine"), entry("mine-fee", { feeForId: "mine" })]);
        await member.db.insert(transfers).values(move("my-move"));
        await settled();
        await remove(member, "mine");
        await run(transfersRepo.softDelete(member.db, "my-move"));
        await remove(member, "dinner");

        await settled();
        await expect(liveIds(owner.db, transactions)).resolves.toStrictEqual([
            "dinner",
            "dinner-fee",
            "late",
            "move-fee",
            "tv",
        ]);
        await expect(liveIds(owner.db, transfers)).resolves.toStrictEqual(["move", "paid", "share"]);
    });

    it("offers a member the deletes the server takes, and no others", async () => {
        await member.db.insert(categories).values({ id: "own", income: false, name: "Own", ...stamp });
        await member.db
            .insert(accounts)
            .values({ currency: "USD", dateCreated: AT, id: "cash", initialBalanceDate: AT, name: "Cash", ...stamp });
        await member.db
            .insert(transactions)
            .values([
                entry("mine", { accountId: "cash", categoryId: "own" }),
                entry("mine-fee", { accountId: "cash", categoryId: "own", feeForId: "mine" }),
            ]);
        await member.db.insert(transfers).values(move("my-move"));
        const refused = (kind: OwnedDeletion, ids: readonly string[]) =>
            ids.filter((id) => takesOthers(member.db, kind, id));
        const check = () => {
            expect(refused("row", ["mine", "mine-fee", "my-move"])).toStrictEqual([]);
            expect(refused("row", ["dinner", "tv", "move", "move-fee", "paid"])).toStrictEqual([
                "dinner",
                "tv",
                "move",
                "move-fee",
                "paid",
            ]);
            // Each is an edit of an entry that stays.
            expect(refused("row", ["dinner-fee", "share", "late"])).toStrictEqual([]);
            expect(refused("category", ["home", "trips", "own"])).toStrictEqual(["home"]);
            expect(refused("account", ["ana", "bank", "card", "cash"])).toStrictEqual(["ana", "bank", "card"]);
            expect(refused("purchase", ["plan"])).toStrictEqual(["plan"]);
        };
        // Before the server stamps what this phone added, and after.
        check();
        await settled();
        check();
    });

    it("lets the owner delete an entry a member added", async () => {
        await member.db.insert(transactions).values(entry("mine"));
        await settled();
        await remove(owner, "mine");
        await settled();

        await expect(liveIds(member.db, transactions)).resolves.not.toContain("mine");
    });

    it.each([
        ["an entry", (phone: Phone) => remove(phone, "dinner")],
        ["a transfer", ({ db }: Phone) => run(transfersRepo.softDelete(db, "move"))],
        ["a purchase and its payments", ({ db }: Phone) => run(installmentsRepo.deletePurchase(db, "plan"))],
        ["a category", ({ db }: Phone) => run(categoriesRepo.remove(db, "home"))],
        ["an account", ({ db }: Phone) => run(accountsRepo.softDelete(db, "card"))],
        ["a person", ({ db }: Phone) => run(accountsRepo.softDelete(db, "ana"))],
    ] as const)("brings back the whole of %s", async (_name, act) => {
        const before = await ledgerOn(owner);
        await act(member);
        member.loseAnswer();
        await expect(member.sync()).rejects.toThrow();

        await expect(settled()).resolves.toStrictEqual(before);
    });

    it("keeps the photo files of an entry it brings back", async () => {
        const keys = ["dinner.jpg", "bill.jpg"].map((name) => photoKeyFor(owner.account.userId, name));
        await run(categoriesRepo.remove(member.db, "home"));
        await member.sync();

        for (const key of keys) {
            await expect(
                authenticatedAs(server, owner.account).mutation(api.photos.releaseUnreferenced, {
                    key,
                    profileId: HOME,
                })
            ).resolves.toStrictEqual({ released: false });
        }
    });

    it("still takes a fee, a share or an installment off someone else's entry", async () => {
        const gone = { deletedAt: later(-1), updatedAt: later(-1) };
        await member.db.update(transactions).set(gone).where(eq(transactions.id, "dinner-fee"));
        await member.db.update(transfers).set(gone).where(eq(transfers.id, "share"));
        await run(installmentsRepo.deleteInstallment(member.db, "second", later(-1)));
        // The same phone then deletes both entries, before any of it is sent.
        await remove(member, "dinner");
        await remove(member, "tv");

        const ledger = await settled();
        await expect(liveIds(owner.db, transactions)).resolves.toStrictEqual(["dinner", "late", "move-fee", "tv"]);
        await expect(liveIds(owner.db, transfers)).resolves.toStrictEqual(["move", "paid"]);
        expect(ledger.installments).toMatchObject([{ deletedAt: null }, { deletedAt: expect.any(Date) }]);
        expect(ledger.installmentPlans).toMatchObject([{ deletedAt: null }]);
    });

    it("brings back the parts of an entry that were sent before it", async () => {
        const held = async () =>
            JSON.stringify(await ledgerOn(owner), (name, value: unknown) => (name === "updatedAt" ? null : value));
        const before = await held();
        await remove(member, "dinner");
        await remove(member, "tv");
        await run(transfersRepo.softDelete(member.db, "move"));
        const parts = ["dinner-fee", "share", "late", "plan", "first", "second", "cash", "alloc", "move-fee"];
        await sendFirst(member, parts);
        await owner.sync();
        await settled();

        await expect(held()).resolves.toBe(before);
    });

    it("leaves deleted what the owner deleted at about the same time", async () => {
        await remove(member, "dinner");
        await run(transfersRepo.softDelete(owner.db, "move", later(-5)));
        await run(transactionsRepo.remove(owner.db, "dinner", later(-5)));
        await member.sync();
        await settled();

        await expect(liveIds(member.db, transactions)).resolves.toStrictEqual(["late", "tv"]);
        await expect(liveIds(member.db, transfers)).resolves.toStrictEqual(["paid"]);
    });

    it("keeps what both people changed and had not sent", async () => {
        await remove(member, "dinner");
        const edit = (phone: Phone, id: string, note: string, minutes: number) =>
            phone.db
                .update(transactions)
                .set({ note, updatedAt: later(minutes) })
                .where(eq(transactions.id, id));
        await edit(member, "tv", "Member", 2);
        await edit(owner, "tv", "Owner", 1);
        await edit(owner, "dinner", "Lunch", -5);
        await member.sync();

        const notes = async () =>
            new Map((await member.db.select().from(transactions)).map((row) => [row.id, row.note] as const));
        await settled();
        expect([(await notes()).get("tv"), (await notes()).get("dinner")]).toStrictEqual(["Member", "Lunch"]);

        // Handed back or not, the entry goes on taking edits from both phones, the later one winning.
        await edit(member, "dinner", "Supper", 3);
        await edit(owner, "dinner", "Brunch", 4);
        await settled();
        expect((await notes()).get("dinner")).toBe("Brunch");
        await edit(member, "dinner", "Supper", 5);
        await settled();
        expect((await notes()).get("dinner")).toBe("Supper");
        const [row] = await owner.db.select().from(transactions).where(eq(transactions.id, "dinner"));
        expect(row?.restoredAt).toBeNull();
    });

    it("lets a category go once other people's entries were moved out of it", async () => {
        await member.db.insert(transactions).values(entry("mine"));
        await settled();
        await member.db
            .update(transactions)
            .set({ categoryId: "trips", updatedAt: later(0) })
            .where(and(isNull(transactions.deletedAt), eq(transactions.categoryId, "home")));
        await run(categoriesRepo.remove(member.db, "home", later(1)));

        const ledger = await settled();
        expect(ledger.categories).toMatchObject([
            { deletedAt: expect.any(Date), id: "home" },
            { deletedAt: null, id: "trips" },
        ]);
        await expect(liveIds(owner.db, transactions)).resolves.toHaveLength(6);
    });

    it("keeps another person's payment when a member deletes their own purchase", async () => {
        await member.db.insert(transactions).values(entry("sofa", { accountId: "card" }));
        await member.db
            .insert(installmentPlans)
            .values({ accountId: "card", dateCreated: AT, id: "sofa-plan", transactionId: "sofa", ...stamp });
        await settled();
        await owner.db.insert(transfers).values(move("help", { installmentPlanId: "sofa-plan" }));
        await settled();
        await run(installmentsRepo.deletePurchase(member.db, "sofa-plan"));

        const ledger = await settled();
        expect(ledger.transfers?.find((row) => row.id === "help")).toMatchObject({
            deletedAt: null,
            installmentPlanId: null,
        });
        await expect(liveIds(owner.db, transactions)).resolves.not.toContain("sofa");
    });

    it("counts every charge of a subscription as whoever started it", async () => {
        const schedule = { onceRecurring: true, recurringAnchorDay: 4, recurringCoefficient: 1, recurringType: 3 };
        await owner.db.insert(transactions).values(entry("rent", schedule));
        await member.db.insert(transactions).values(entry("gym", { ...schedule, amount: 15 }));
        await settled();
        // Each month's charges are written by whichever phone opens first.
        for (const [phone, day] of [
            [member, "2026-04-05"],
            [owner, "2026-05-05"],
            [member, "2026-06-05"],
        ] as const) {
            await run(backfillAllRecurring(phone.db, new Date(`${day}T12:00:00.000Z`)));
            await settled();
        }
        const charges = async (phone: Phone, note: string) =>
            await phone.db
                .select()
                .from(transactions)
                .where(and(eq(transactions.note, note), isNull(transactions.deletedAt)))
                .orderBy(transactions.date);
        expect(new Set((await charges(owner, "rent")).map((row) => row.createdBy))).toStrictEqual(
            new Set([owner.account.userId])
        );
        expect(new Set((await charges(owner, "gym")).map((row) => row.createdBy))).toStrictEqual(
            new Set([member.account.userId])
        );

        // Deleting the last charge also logs the next one, which must not double the schedule it hands back.
        const rents = (await charges(owner, "rent")).length;
        const last = (await charges(member, "rent")).at(-1);
        await remove(member, last?.id ?? "");
        const [gym] = (await charges(member, "gym")).slice(-1);
        await remove(member, gym?.id ?? "");
        await settled();

        const kept = await charges(owner, "rent");
        expect(kept.filter((row) => row.recurringType !== 0)).toHaveLength(1);
        expect(kept).toHaveLength(rents + 1);
        expect((await charges(owner, "gym")).some((row) => row.id === gym?.id)).toBe(false);
    });

    it("lets a member link and unlink someone else's payment, which stays that person's", async () => {
        await owner.db.insert(accounts).values({
            currency: "USD",
            dateCreated: AT,
            id: "loan",
            initialBalance: -1000,
            initialBalanceDate: AT,
            interestRate: 0.12,
            kind: "liability",
            loanFirstDue: AT,
            loanFromAccountId: "bank",
            loanPayment: 40,
            loanPrincipal: 1000,
            loanTermMonths: 60,
            name: "Loan",
            ...stamp,
        });
        await owner.db.insert(transactions).values(entry("payment"));
        await settled();
        const transferId = await run(linkExpenseToLoan(member.db, { loanId: "loan", transactionId: "payment" }));
        await settled();
        await expect(liveIds(owner.db, transactions)).resolves.not.toContain("payment");
        await expect(liveIds(owner.db, transfers)).resolves.toContain(transferId);

        await run(transfersRepo.softDelete(member.db, transferId));
        await settled();
        await expect(liveIds(owner.db, transfers)).resolves.toContain(transferId);

        const id = await run(unlinkLoanPayment(member.db, { transferId }));
        await settled();
        await expect(liveIds(owner.db, transfers)).resolves.not.toContain(transferId);
        const [back] = await owner.db.select().from(transactions).where(eq(transactions.id, id));
        expect(back).toMatchObject({ createdBy: owner.account.userId, deletedAt: null });
    });
});
