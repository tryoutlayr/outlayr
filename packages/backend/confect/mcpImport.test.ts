/// <reference types="vite/client" />

import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, categoryPush, modules, seedProUser } from "./test.helpers";
import type { SeededIdentity } from "./test.helpers";

afterEach(() => {
    vi.useRealTimers();
});

type TestClient = TestConvex<typeof schema>;
type PushRows = FunctionArgs<typeof api.sync.push>["rows"];
type PreviewArgs = Omit<FunctionArgs<typeof internal.mcpEntries.previewImport>, "user">;
type ImportArgs = Omit<FunctionArgs<typeof internal.mcpEntries.importEntries>, "user">;
type PreviewRow = PreviewArgs["rows"][number];
type ImportRow = ImportArgs["rows"][number];

const at = (iso: string) => Date.parse(iso);

const userOf = (who: SeededIdentity) => ({
    connectionId: "test",
    scopes: ["ledger:read", "ledger:write"],
    userId: who.userId,
});

const accountPush = (localId: string, name: string, archived = false): PushRows[number] => ({
    deletedAt: null,
    fields: {
        archivedAt: archived ? 1 : null,
        checkedAt: null,
        creditLimit: null,
        currency: "USD",
        customColor: null,
        dateCreated: 0,
        emoji: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        initialBalance: 0,
        initialBalanceDate: 0,
        initialBalanceUsd: 0,
        kind: "asset",
        name,
        sortOrder: 0,
    },
    localId,
    table: "accounts",
    updatedAt: 1,
});

const ledgerTransaction = (
    localId: string,
    fields: {
        readonly accountId?: string | null;
        readonly amount: number;
        readonly categoryId?: string | null;
        readonly currency?: string;
        readonly date: number;
        readonly income?: boolean;
        readonly note: string;
    }
): PushRows[number] => {
    const currency = fields.currency ?? "USD";
    return {
        deletedAt: null,
        fields: {
            accountId: fields.accountId ?? null,
            amount: fields.amount,
            amountUsd: currency === "USD" ? fields.amount : null,
            categoryId: fields.categoryId ?? null,
            currency,
            customColor: null,
            date: fields.date,
            day: 0,
            details: null,
            emoji: null,
            exchangeRate: null,
            exchangeRateType: null,
            icon: null,
            imageColor: null,
            imageKey: null,
            income: fields.income ?? false,
            month: 0,
            note: fields.note,
            onceRecurring: false,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: 0,
        },
        localId,
        table: "transactions",
        updatedAt: 1,
    };
};

const appMeta = (key: string, value: string): PushRows[number] => ({
    deletedAt: null,
    fields: { value },
    localId: key,
    table: "appMeta",
    updatedAt: 1,
});

interface SeedOptions {
    readonly accounts?: readonly PushRows[number][];
    readonly currency?: string;
    readonly timeZone?: string;
    readonly transactions?: readonly PushRows[number][];
}

async function seedLedger(t: TestClient, options: SeedOptions = {}): Promise<SeededIdentity> {
    revenuecatTest.register(t);
    const owner = await seedProUser(t);
    await authenticatedAs(t, owner).mutation(api.sync.push, {
        deviceId: "phone",
        rows: [
            categoryPush("groceries", "Groceries"),
            categoryPush("coffee", "Coffee"),
            categoryPush("salary", "Salary", true),
            ...(options.accounts ?? []),
            ...(options.transactions ?? []),
            appMeta("currency", options.currency ?? "USD"),
            appMeta("timeZone", options.timeZone ?? "UTC"),
        ],
    });
    return owner;
}

const preview = (t: TestClient, who: SeededIdentity, rows: PreviewRow[]) =>
    t.query(internal.mcpEntries.previewImport, { rows, user: userOf(who) });

const importRows = (t: TestClient, who: SeededIdentity, args: ImportArgs) =>
    t.mutation(internal.mcpEntries.importEntries, { ...args, user: userOf(who) });

const transactionRows = (t: TestClient) => t.run((ctx) => ctx.db.query("transactions").collect());

const currentSeq = (t: TestClient, who: SeededIdentity) => authenticatedAs(t, who).query(api.sync.currentSeq, {});

function itemOf<T extends { readonly row: { readonly rowId: string } }>(items: readonly T[], rowId: string): T {
    const found = items.find((item) => item.row.rowId === rowId);
    if (found === undefined) {
        throw new Error(`Missing item ${rowId}`);
    }
    return found;
}

describe("preview_import and import_transactions", () => {
    it("previews ready, duplicate and unresolved rows without writing", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t, {
            transactions: [
                ledgerTransaction("old", {
                    amount: 10,
                    categoryId: "groceries",
                    date: at("2026-10-08T16:00:00Z"),
                    note: "Old shop",
                }),
            ],
        });
        const before = await currentSeq(t, owner);
        const countBefore = (await transactionRows(t)).length;

        const result = await preview(t, owner, [
            {
                rowId: "r1",
                kind: "expense",
                amount: 12.34,
                date: "2026-10-08",
                category: "Groceries",
                note: "Fresh",
            },
            {
                rowId: "r2",
                kind: "expense",
                amount: 10,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Different",
            },
            {
                rowId: "r3",
                kind: "expense",
                amount: 5,
                date: "2026-10-08",
                note: "Never seen before",
            },
        ]);

        expect(result.ready).toStrictEqual([
            {
                account: null,
                category: "Groceries",
                categorySource: "given",
                row: {
                    accountId: null,
                    amount: 12.34,
                    categoryId: "groceries",
                    currency: "USD",
                    date: "2026-10-08",
                    kind: "expense",
                    note: "Fresh",
                    rowId: "r1",
                },
            },
        ]);
        expect(result.duplicates).toHaveLength(1);
        expect(result.duplicates[0]).toMatchObject({
            row: { rowId: "r2", amount: 10, categoryId: "groceries" },
            matches: [
                {
                    account: null,
                    amount: 10,
                    currency: "USD",
                    date: "2026-10-08",
                    entryId: "old",
                    note: "Old shop",
                    rowId: null,
                },
            ],
        });
        expect(result.unresolved).toHaveLength(1);
        expect(result.unresolved[0]?.rowId).toBe("r3");
        expect(result.unresolved[0]?.problems.join(" ")).toMatch(/category/i);
        await expect(currentSeq(t, owner)).resolves.toBe(before);
        await expect(transactionRows(t)).resolves.toHaveLength(countBefore);
    });

    it("keeps category null blank even when a rule and history would fill it", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t, {
            transactions: [
                ledgerTransaction("history-rule", {
                    amount: 3,
                    categoryId: "groceries",
                    date: at("2026-09-01T16:00:00Z"),
                    note: "SQ *BLUE BOTTLE",
                }),
                ledgerTransaction("history-corner", {
                    amount: 4,
                    categoryId: "groceries",
                    date: at("2026-09-02T16:00:00Z"),
                    note: "Corner Shop",
                }),
            ],
        });
        await t.mutation(internal.mcpManagement.setMerchantRule, {
            categoryId: "coffee",
            descriptor: "SQ *BLUE BOTTLE",
            displayName: "Blue Bottle Coffee",
            user: { connectionId: "test", scopes: ["ledger:manage"], userId: owner.userId },
        });

        const result = await preview(t, owner, [
            {
                rowId: "blank",
                kind: "expense",
                amount: 5,
                date: "2026-10-08",
                category: null,
                note: "SQ *BLUE BOTTLE",
            },
            {
                rowId: "rule",
                kind: "expense",
                amount: 6,
                date: "2026-10-08",
                note: "SQ *BLUE BOTTLE",
            },
            {
                rowId: "history",
                kind: "expense",
                amount: 7,
                date: "2026-10-08",
                note: "Corner Shop",
            },
            {
                rowId: "blank-id",
                kind: "expense",
                amount: 8,
                date: "2026-10-08",
                categoryId: null,
                note: "Corner Shop",
            },
        ]);

        expect(itemOf(result.ready, "blank").row).toMatchObject({
            categoryId: null,
            note: "SQ *BLUE BOTTLE",
        });
        expect(result.ready.find((item) => item.row.rowId === "blank")).toMatchObject({
            category: null,
            categorySource: "blank",
        });
        expect(result.ready.find((item) => item.row.rowId === "rule")).toMatchObject({
            category: "Coffee",
            categorySource: "rule",
            row: { categoryId: "coffee", note: "SQ *BLUE BOTTLE" },
        });
        expect(result.ready.find((item) => item.row.rowId === "history")).toMatchObject({
            category: "Groceries",
            categorySource: "history",
            row: { categoryId: "groceries", note: "Corner Shop" },
        });
        expect(result.ready.find((item) => item.row.rowId === "blank-id")).toMatchObject({
            category: null,
            categorySource: "blank",
            row: { categoryId: null },
        });

        const committed = await importRows(t, owner, {
            idempotencyKey: "blank-category",
            rows: [itemOf(result.ready, "blank").row],
        });
        expect(committed.imported).toBe(1);
        const stored = await t.run((ctx) =>
            ctx.db
                .query("transactions")
                .withIndex("by_user_and_localId", (q) =>
                    q.eq("userId", owner.userId).eq("localId", committed.rows[0]?.id ?? "")
                )
                .unique()
        );
        expect(stored).toMatchObject({
            amount: 5,
            categoryId: null,
            note: "SQ *BLUE BOTTLE",
        });
    });

    it("keeps an offset statement timestamp through preview, import and duplicate matching", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t, { timeZone: "America/New_York" });
        const input = {
            amount: 5,
            categoryId: "coffee",
            kind: "expense",
            rowId: "a",
            timestamp: "2026-11-02T04:27:00Z",
        } as const;
        const previewed = await preview(t, owner, [input]);
        const { row } = itemOf(previewed.ready, "a");
        const time = { date: "2026-11-01", timestamp: "2026-11-02T04:27:00.000Z" };
        expect(row).toMatchObject(time);
        await importRows(t, owner, { idempotencyKey: "statement", rows: [row] });
        const retry = await importRows(t, owner, {
            idempotencyKey: "statement",
            rows: [{ ...row, allowDuplicate: true, timestamp: "2026-11-01T23:27-05:00" }],
        });
        expect(retry.rows[0]?.status).toBe("alreadyImported");
        await expect(transactionRows(t)).resolves.toMatchObject([
            {
                date: at(input.timestamp),
                day: at("2026-11-01T04:00:00Z"),
                month: at("2026-11-01T04:00:00Z"),
            },
        ]);
        expect((await preview(t, owner, [input])).duplicates[0]?.matches).toMatchObject([time]);
    });

    it("retries safely, including allowed identical rows and a deleted entry", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t);
        const previewed = await preview(t, owner, [
            {
                rowId: "a",
                kind: "expense",
                amount: 5,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Same",
            },
            {
                rowId: "b",
                kind: "expense",
                amount: 5,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Same",
            },
        ]);
        expect(previewed.duplicates).toHaveLength(1);
        const rows: ImportRow[] = [
            itemOf(previewed.ready, "a").row,
            { ...itemOf(previewed.duplicates, "b").row, allowDuplicate: true },
        ];

        const first = await importRows(t, owner, { idempotencyKey: "identical", rows });
        expect(first).toMatchObject({
            imported: 2,
            rows: [
                { rowId: "a", status: "imported" },
                { rowId: "b", status: "imported" },
            ],
        });
        const afterFirstSeq = await currentSeq(t, owner);
        await expect(transactionRows(t)).resolves.toHaveLength(2);

        const retry = await importRows(t, owner, { idempotencyKey: "identical", rows });
        expect(retry).toStrictEqual({
            imported: 0,
            rows: [
                { ...first.rows[0], status: "alreadyImported" },
                { ...first.rows[1], status: "alreadyImported" },
            ],
        });
        await expect(transactionRows(t)).resolves.toHaveLength(2);
        await expect(currentSeq(t, owner)).resolves.toBe(afterFirstSeq);

        const firstId = first.rows[0]?.id ?? "";
        await t.run(async (ctx) => {
            const row = await ctx.db
                .query("transactions")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", owner.userId).eq("localId", firstId))
                .unique();
            if (row === null) {
                throw new Error("Missing imported row");
            }
            await ctx.db.patch(row._id, { deletedAt: Date.now() });
        });

        const afterDelete = await importRows(t, owner, { idempotencyKey: "identical", rows });
        expect(afterDelete).toStrictEqual({
            imported: 0,
            rows: [
                { ...first.rows[0], status: "deletedSince" },
                { ...first.rows[1], status: "alreadyImported" },
            ],
        });
        await expect(transactionRows(t)).resolves.toHaveLength(2);
        const kept = await t.run((ctx) =>
            ctx.db
                .query("transactions")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", owner.userId).eq("localId", firstId))
                .unique()
        );
        expect(kept?.deletedAt).not.toBeNull();
    });

    it("imports different rows reused under the same idempotencyKey", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t);
        const firstPreview = await preview(t, owner, [
            {
                rowId: "same-id",
                kind: "expense",
                amount: 5,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "First",
            },
        ]);
        const first = await importRows(t, owner, {
            idempotencyKey: "reused-key",
            rows: [itemOf(firstPreview.ready, "same-id").row],
        });
        expect(first.imported).toBe(1);

        const secondPreview = await preview(t, owner, [
            {
                rowId: "same-id",
                kind: "expense",
                amount: 6,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Second",
            },
        ]);
        const second = await importRows(t, owner, {
            idempotencyKey: "reused-key",
            rows: [itemOf(secondPreview.ready, "same-id").row],
        });
        expect(second.imported).toBe(1);
        expect(second.rows[0]).toMatchObject({ rowId: "same-id", status: "imported" });
        expect(second.rows[0]?.id).not.toBe(first.rows[0]?.id);
        await expect(transactionRows(t)).resolves.toHaveLength(2);
    });

    it("takes an approved duplicate in any order, but not two identical unapproved rows", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t);
        const row: ImportRow = {
            accountId: null,
            amount: 5,
            categoryId: null,
            currency: "USD",
            date: "2026-10-08",
            kind: "expense",
            note: "Shop",
            rowId: "a",
        };

        await expect(
            importRows(t, owner, { idempotencyKey: "order", rows: [row, { ...row, rowId: "b" }] })
        ).rejects.toThrow("likely duplicates: b.");
        await expect(
            importRows(t, owner, { idempotencyKey: "order", rows: [{ ...row, allowDuplicate: true, rowId: "b" }, row] })
        ).resolves.toMatchObject({ imported: 2, rows: [{ rowId: "b" }, { rowId: "a" }] });
    });

    it("never reports a retried row as saved when its account, category or note changed", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t, {
            accounts: [accountPush("cash", "Cash"), accountPush("card", "Card")],
        });
        const row: ImportRow = {
            accountId: "cash",
            amount: 5,
            categoryId: "groceries",
            currency: "USD",
            date: "2026-10-08",
            kind: "expense",
            note: "Shop",
            rowId: "a",
        };
        const send = (changed: Partial<ImportRow>) =>
            importRows(t, owner, { idempotencyKey: "changed", rows: [{ ...row, ...changed }] });
        await send({});

        await expect(send({ categoryId: null })).rejects.toThrow("likely duplicates");
        await expect(send({ note: "Shop again" })).rejects.toThrow("likely duplicates");
        await expect(transactionRows(t)).resolves.toHaveLength(1);
        await expect(send({ accountId: "card" })).resolves.toMatchObject({ imported: 1 });
    });

    it("refuses a row that became a duplicate after preview, unless it is allowed", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t);
        const previewed = await preview(t, owner, [
            {
                rowId: "r1",
                kind: "expense",
                amount: 9,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "New note",
            },
        ]);
        const { row } = itemOf(previewed.ready, "r1");
        await t.mutation(internal.mcpEntries.logEntry, {
            amount: 9,
            categoryId: "groceries",
            date: "2026-10-08",
            kind: "expense",
            note: "Existing",
            user: userOf(owner),
        });
        const seqBefore = await currentSeq(t, owner);
        await expect(transactionRows(t)).resolves.toHaveLength(1);

        await expect(importRows(t, owner, { idempotencyKey: "landed", rows: [row] })).rejects.toThrow(
            /r1[\s\S]*allowDuplicate/
        );
        await expect(currentSeq(t, owner)).resolves.toBe(seqBefore);
        await expect(transactionRows(t)).resolves.toHaveLength(1);

        const allowed = await importRows(t, owner, {
            idempotencyKey: "landed",
            rows: [{ ...row, allowDuplicate: true }],
        });
        expect(allowed.imported).toBe(1);
        expect(allowed.rows[0]).toMatchObject({ rowId: "r1", status: "imported" });
        await expect(transactionRows(t)).resolves.toHaveLength(2);
    });

    it("refuses the whole batch when one row is invalid and writes nothing", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t);
        const seqBefore = await currentSeq(t, owner);
        const rows: ImportRow[] = [
            {
                rowId: "good",
                accountId: null,
                amount: 4,
                categoryId: "groceries",
                currency: "USD",
                date: "2026-10-08",
                kind: "expense",
                note: "Good",
            },
            {
                rowId: "bad",
                accountId: null,
                amount: 5,
                categoryId: "missing",
                currency: "USD",
                date: "2026-10-08",
                kind: "expense",
                note: "Bad",
            },
        ];

        await expect(importRows(t, owner, { idempotencyKey: "invalid", rows })).rejects.toThrow(/bad[\s\S]*category/i);
        await expect(transactionRows(t)).resolves.toHaveLength(0);
        await expect(currentSeq(t, owner)).resolves.toBe(seqBefore);
    });

    it("lists every problem on an unresolved preview row", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t, { accounts: [accountPush("old-card", "Old Card", true)] });
        const result = await preview(t, owner, [
            {
                rowId: "many",
                accountId: "old-card",
                categoryId: "missing",
                amount: 0,
                currency: "ZZZ",
                date: "not-a-date",
                kind: "expense",
                note: "Broken",
            },
        ]);
        expect(result.unresolved).toHaveLength(1);
        const problems = result.unresolved[0]?.problems.join(" ") ?? "";
        expect(problems).toMatch(/ZZZ/);
        expect(problems).toMatch(/zero/);
        expect(problems).toMatch(/calendar day/);
        expect(problems).toMatch(/Old Card is archived/);
        expect(problems).toMatch(/category/);
    });

    it("compares duplicate days in the ledger zone and refuses a different known account", async () => {
        const t = convexTest(schema, modules);
        const owner = await seedLedger(t, {
            accounts: [accountPush("cash", "Cash"), accountPush("card", "Card")],
            timeZone: "America/Los_Angeles",
            transactions: [
                // 19:00 on Oct 7 in Los Angeles, though Oct 8 in UTC.
                ledgerTransaction("early", {
                    amount: 5,
                    categoryId: "groceries",
                    date: at("2026-10-08T02:00:00Z"),
                    note: "Early",
                }),
                // 19:00 on Oct 8 in Los Angeles, though Oct 9 in UTC.
                ledgerTransaction("late", {
                    accountId: "cash",
                    amount: 7,
                    categoryId: "groceries",
                    date: at("2026-10-09T02:00:00Z"),
                    note: "Late",
                }),
                ledgerTransaction("within", {
                    amount: 11,
                    categoryId: "groceries",
                    date: at("2026-10-05T19:00:00Z"),
                    note: "ACME Coffee",
                }),
                ledgerTransaction("outside", {
                    amount: 13,
                    categoryId: "groceries",
                    date: at("2026-10-04T19:00:00Z"),
                    note: "ACME Coffee",
                }),
            ],
        });

        const result = await preview(t, owner, [
            {
                rowId: "not-same-day",
                kind: "expense",
                amount: 5,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Unrelated",
            },
            {
                rowId: "same-day",
                kind: "expense",
                amount: 7,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Different",
            },
            {
                rowId: "other-account",
                kind: "expense",
                amount: 7,
                accountId: "card",
                date: "2026-10-08",
                categoryId: "groceries",
                note: "Another",
            },
            {
                rowId: "within-three",
                kind: "expense",
                amount: 11,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "ACME Coffee Store",
            },
            {
                rowId: "beyond-three",
                kind: "expense",
                amount: 13,
                date: "2026-10-08",
                categoryId: "groceries",
                note: "ACME Coffee Store",
            },
        ]);

        expect(result.ready.map((item) => item.row.rowId).toSorted()).toStrictEqual(
            ["not-same-day", "other-account", "beyond-three"].toSorted()
        );
        expect(itemOf(result.duplicates, "same-day")).toMatchObject({
            matches: [{ entryId: "late", date: "2026-10-08", rowId: null }],
        });
        expect(itemOf(result.duplicates, "within-three")).toMatchObject({
            matches: [{ entryId: "within", date: "2026-10-05", rowId: null }],
        });
        expect(result.duplicates.map((item) => item.row.rowId).toSorted()).toStrictEqual(
            ["same-day", "within-three"].toSorted()
        );
    });
});
