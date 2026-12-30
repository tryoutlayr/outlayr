/// <reference types="vite/client" />

import { canonicalUsd } from "@outlayr/money/canonical-usd";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import type { FunctionArgs } from "convex/server";
import * as Effect from "effect/Effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { transactionFields } from "./lib/syncTables";
import { MEMORY_WINDOW } from "./mcpEntries";
import { authenticatedAs, categoryPush, modules, seedAuthUser, seedProUser } from "./test.helpers";
import type { SeededIdentity } from "./test.helpers";

afterEach(() => {
    vi.useRealTimers();
});

type TestClient = TestConvex<typeof schema>;
type PushRows = FunctionArgs<typeof api.sync.push>["rows"];
type LogArgs = Omit<FunctionArgs<typeof internal.mcpEntries.logEntry>, "user">;

const HOUR = 3_600_000;
const at = (iso: string) => Date.parse(iso);

const caracasEntry: PushRows[number] = {
    deletedAt: null,
    fields: {
        accountId: null,
        amount: 4.5,
        amountUsd: 4.5,
        categoryId: "coffee",
        currency: "USD",
        customColor: null,
        date: at("2026-10-08T15:00:00Z"),
        day: at("2026-10-08T04:00:00Z"),
        details: null,
        emoji: null,
        exchangeRate: 1,
        exchangeRateType: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        income: false,
        month: at("2026-10-01T04:00:00Z"),
        note: "Blue Bottle",
        onceRecurring: false,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: 0,
    },
    localId: "earlier",
    table: "transactions",
    updatedAt: 1,
};

async function ledger(t: TestClient): Promise<SeededIdentity> {
    revenuecatTest.register(t);
    const owner = await seedProUser(t);
    await authenticatedAs(t, owner).mutation(api.sync.push, {
        deviceId: "phone",
        rows: [
            categoryPush("groceries", "Groceries"),
            categoryPush("coffee", "Coffee"),
            categoryPush("salary", "Salary", true),
            { deletedAt: null, fields: { value: "EUR" }, localId: "currency", table: "appMeta", updatedAt: 1 },
            caracasEntry,
        ],
    });
    await t.run(async (ctx) => {
        await ctx.db.insert("exchangeRates", {
            date: "2026-09-30",
            fetchedAt: 0,
            quote: "EUR",
            rate: 0.9,
            rateType: "official",
            source: "openexchangerates",
        });
    });
    return owner;
}

const log = (t: TestClient, who: SeededIdentity, args: LogArgs) =>
    t.mutation(internal.mcpEntries.logEntry, {
        user: { connectionId: "test", scopes: ["ledger:write"], userId: who.userId },
        ...args,
    });

describe("log_entry", () => {
    it("lands as the next seq, with every synced field, for the owner's devices only", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const stranger = await seedProUser(t);
        const before = await authenticatedAs(t, owner).query(api.sync.currentSeq, {});

        const entry = await log(t, owner, {
            amount: -12.345,
            category: "  groceries ",
            currency: "usd",
            date: "2026-10-01",
            kind: "expense",
        });

        expect(entry).toStrictEqual({
            account: null,
            amount: 12.34,
            category: "Groceries",
            categoryId: "groceries",
            currency: "USD",
            date: "2026-10-01",
            details: null,
            id: expect.any(String),
            kind: "expense",
            merchant: { emoji: null, icon: null, imageKey: null, name: null },
            note: "",
            repeat: null,
            tags: [],
            timestamp: "2026-10-01T16:00:00.000Z",
            version: before,
        });
        const page = await authenticatedAs(t, owner).query(api.sync.pullSince, { cursor: before - 1 });
        expect(page.rows).toHaveLength(1);
        const [row] = page.rows;
        expect(row).toMatchObject({ deletedAt: null, deviceId: "mcp", seq: before, table: "transactions" });
        expect(row?.localId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
        expect(Object.keys(row?.fields ?? {}).toSorted()).toStrictEqual(Object.keys(transactionFields).toSorted());
        expect(row?.fields).toMatchObject({
            accountId: null,
            amount: 12.34,
            amountUsd: 12.34,
            categoryId: "groceries",
            currency: "USD",
            date: at("2026-10-01T16:00:00Z"),
            day: at("2026-10-01T04:00:00Z"),
            exchangeRate: 1,
            exchangeRateType: null,
            income: false,
            month: at("2026-10-01T04:00:00Z"),
            note: "Groceries",
            onceRecurring: false,
            recurringCoefficient: 1,
            recurringType: 0,
        });
        await expect(authenticatedAs(t, owner).query(api.sync.currentSeq, {})).resolves.toBe(before + 1);
        await expect(authenticatedAs(t, stranger).query(api.sync.pullSince, { cursor: 0 })).resolves.toMatchObject({
            rows: [],
        });
    });

    it("lands an entry on its own midnights across a DST change in the stored zone", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        await authenticatedAs(t, owner).mutation(api.sync.push, {
            deviceId: "phone",
            rows: [
                {
                    deletedAt: null,
                    fields: { value: "America/New_York" },
                    localId: "timeZone",
                    table: "appMeta",
                    updatedAt: 1,
                },
            ],
        });
        const before = await authenticatedAs(t, owner).query(api.sync.currentSeq, {});

        const entry = await log(t, owner, {
            amount: 3,
            category: "Coffee",
            currency: "USD",
            date: "2025-11-05",
            kind: "expense",
        });

        expect(entry.date).toBe("2025-11-05");
        const page = await authenticatedAs(t, owner).query(api.sync.pullSince, { cursor: before - 1 });
        expect(page.rows[0]?.fields).toMatchObject({
            date: at("2025-11-05T17:00:00Z"),
            day: at("2025-11-05T05:00:00Z"),
            month: at("2025-11-01T04:00:00Z"),
        });
    });

    it("keeps same-day bank times distinct across reads and only moves the time on an explicit edit", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(at("2026-10-10T08:00:00Z"));
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const setZone = (value: string, updatedAt: number) =>
            authenticatedAs(t, owner).mutation(api.sync.push, {
                deviceId: "phone",
                rows: [{ deletedAt: null, fields: { value }, localId: "timeZone", table: "appMeta", updatedAt }],
            });
        await setZone("Pacific/Kiritimati", 1);
        const user = { connectionId: "test", scopes: ["ledger:read", "ledger:edit"], userId: owner.userId };
        const args = { amount: 5, category: "Coffee", date: "2026-10-10", kind: "expense" } as const;
        const lunch = { ...args, idempotencyKey: "lunch", timestamp: "2026-10-10T12:35+14:00" };
        const later = await log(t, owner, lunch);
        const earlier = await log(t, owner, { ...args, timestamp: "2026-10-10T09:27:00.123+14:00" });
        const expected = [
            { date: args.date, id: later.id, timestamp: "2026-10-09T22:35:00.000Z" },
            { date: args.date, id: earlier.id, timestamp: "2026-10-09T19:27:00.123Z" },
        ];
        await expect(t.query(internal.mcpLedger.recentTransactions, { limit: 2, user })).resolves.toMatchObject(
            expected
        );
        const search = () => t.query(internal.mcpLedger.searchTransactions, { from: args.date, to: args.date, user });
        expect((await search()).entries).toMatchObject(expected);

        const change = { date: args.date, entryId: earlier.id, expectedVersion: earlier.version, user };
        await expect(t.mutation(internal.mcpEntries.updateEntry, change)).resolves.toStrictEqual(earlier);
        await expect(t.mutation(internal.mcpEntries.updateEntry, { ...change, date: " " })).resolves.toStrictEqual(
            earlier
        );
        const moved = await t.mutation(internal.mcpEntries.updateEntry, {
            ...change,
            timestamp: "2026-10-09T23:15:00Z",
        });
        expect(moved.version).toBeGreaterThan(earlier.version);
        expect((await search()).entries[0]).toMatchObject({
            date: args.date,
            id: earlier.id,
            timestamp: "2026-10-09T23:15:00.000Z",
            version: moved.version,
        });

        // The two sides of the date line share a UTC midnight. Moving zones must not refile either entry.
        await setZone("America/New_York", 2);
        await expect(log(t, owner, lunch)).resolves.toStrictEqual(later);
        const exported = await t.query(internal.mcpLedger.exportCsv, { from: args.date, to: args.date, user });
        expect(exported.csv).toContain(moved.timestamp);
        const [read] = (await search()).entries;
        const edited = await t.mutation(internal.mcpEntries.updateEntry, {
            ...change,
            date: read?.date ?? "",
            expectedVersion: moved.version,
            amount: 7,
        });
        expect(edited).toMatchObject({ date: args.date, timestamp: moved.timestamp });
        expect((await search()).entries[0]).toMatchObject({ amount: 7, id: earlier.id });
        await expect(log(t, owner, { ...lunch, date: "2026-10-01" })).rejects.toThrow(/already used/);

        // The original instant already falls on Oct 9 in New York, but the entry was filed on Oct 10.
        await expect(
            t.mutation(internal.mcpEntries.updateEntry, {
                ...change,
                date: "2026-10-09",
                expectedVersion: edited.version,
            })
        ).resolves.toMatchObject({ date: "2026-10-09", timestamp: "2026-10-09T16:00:00.000Z" });
    });

    it("rejects ambiguous times, invalid offsets, calendar rollovers and a conflicting ledger day", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const args = { amount: 5, category: "Coffee", kind: "expense" } as const;
        for (const timestamp of [
            "2026-10-09T09:27",
            "2026-10-09T09:27+14:30",
            "2026-10-09T09:27-02:60",
            "2026-02-30T12:00Z",
        ]) {
            await expect(log(t, owner, { ...args, timestamp })).rejects.toThrow(/timestamp/);
        }
        await expect(log(t, owner, { ...args, date: "2026-10-09", timestamp: "2026-10-09T01:00Z" })).rejects.toThrow(
            /2026-10-08/
        );
    });

    it("refuses a caller without Pro and writes nothing", async () => {
        const t = convexTest(schema, modules);
        revenuecatTest.register(t);
        const free = await seedAuthUser(t);

        await expect(log(t, free, { amount: 5, kind: "expense" })).rejects.toThrow(/Outlayr Pro/);
        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(0);
    });

    it("refuses an amount past the ledger's 13-digit ceiling", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        await expect(log(t, owner, { amount: 1e300, category: "Coffee", kind: "expense" })).rejects.toThrow(
            "amount must be at most 9,999,999,999,999."
        );
    });

    it("matches categories on the entry's own side and lists them on a miss", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        await expect(log(t, owner, { amount: 5, category: "Salary", kind: "expense" })).rejects.toThrow(
            'No expense category is named "Salary". Use one of: Groceries, Coffee.'
        );
        await expect(log(t, owner, { amount: 5, kind: "expense", note: "Corner shop" })).rejects.toThrow(
            "Pass a category for this expense. Use one of: Groceries, Coffee."
        );
        await expect(log(t, owner, { amount: 5, kind: "expense", note: "blue bottle" })).resolves.toMatchObject({
            category: "Coffee",
            note: "blue bottle",
        });
        await expect(log(t, owner, { amount: 900, category: "SALARY", kind: "income" })).resolves.toMatchObject({
            category: "Salary",
            kind: "income",
        });
    });

    it("freezes a foreign entry exactly as the device's canonicalUsd would", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        await log(t, owner, { amount: 100, category: "Groceries", date: "2026-10-02", kind: "expense" });
        await log(t, owner, { amount: 100, category: "Groceries", currency: "GBP", kind: "expense" });

        const rows = await t.run((ctx) =>
            ctx.db
                .query("transactions")
                .filter((q) => q.eq(q.field("deviceId"), "mcp"))
                .collect()
        );
        const expected = await Effect.runPromise(
            canonicalUsd((quote) => Effect.succeed(quote === "EUR" ? { date: "2026-09-30", rate: 0.9 } : null), {
                amount: 100,
                currency: "EUR",
                date: new Date(at("2026-10-02T16:00:00Z")),
                displayCurrency: "EUR",
            })
        );
        expect(
            rows.map(({ amountUsd, currency, exchangeRate, exchangeRateType }) => ({
                amountUsd,
                currency,
                exchangeRate,
                exchangeRateType,
            }))
        ).toStrictEqual([
            { ...expected, currency: "EUR" },
            { amountUsd: null, currency: "GBP", exchangeRate: null, exchangeRateType: "official" },
        ]);
        expect(expected.amountUsd).toBe(111.111111);
    });

    it("logs a retried call once, and refuses a reused key for a different entry", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const args = { amount: 7, category: "Coffee", idempotencyKey: "call-1", kind: "expense" } as const;

        const first = await log(t, owner, args);
        await expect(log(t, owner, args)).resolves.toStrictEqual(first);
        await expect(log(t, owner, { ...args, amount: 8 })).rejects.toThrow(/already used/);

        const logged = await t.run((ctx) =>
            ctx.db
                .query("transactions")
                .filter((q) => q.eq(q.field("deviceId"), "mcp"))
                .collect()
        );
        expect(logged).toHaveLength(1);
        expect(logged[0]?.date).toBeGreaterThan(Date.now() - HOUR);
    });

    it("reports the original entry was deleted when its request is retried", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const args = { amount: 7, category: "Coffee", idempotencyKey: "delete-and-retry", kind: "expense" } as const;
        await log(t, owner, args);
        await t.run(async (ctx) => {
            const entry = await ctx.db
                .query("transactions")
                .filter((q) => q.eq(q.field("deviceId"), "mcp"))
                .unique();
            if (!entry) {
                throw new Error("Missing logged entry.");
            }
            await ctx.db.patch(entry._id, { deletedAt: Date.now() });
        });
        await expect(log(t, owner, args)).rejects.toThrow("The entry saved with this idempotency key was deleted.");
    });

    it("puts a monthly repeat in upcoming_charges on the entry's day", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-10-09T15:00:00Z"));
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        const entry = await log(t, owner, {
            amount: 15.99,
            category: "Groceries",
            date: "2026-10-09",
            kind: "expense",
            repeat: { every: "month" },
        });

        expect(entry.repeat).toStrictEqual({ every: "month", interval: 1, until: null });
        const user = { connectionId: "test", scopes: ["ledger:read"], userId: owner.userId };
        const { charges } = await t.query(internal.mcpLedger.upcomingCharges, { user });
        expect(charges.find((charge) => charge.category === "Groceries")).toMatchObject({
            nextCharge: "2026-11-09",
            repeats: { cadence: "monthly", every: 1 },
        });
        const stored = await t.run((ctx) =>
            ctx.db
                .query("transactions")
                .filter((q) => q.eq(q.field("localId"), entry.id))
                .unique()
        );
        expect(stored).toMatchObject({
            onceRecurring: true,
            recurringAnchorDay: 9,
            recurringCoefficient: 1,
            recurringType: RECURRING_TYPE.monthly,
        });
    });

    it("steps a repeat forward by its interval, two weeks at a time", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-10-09T15:00:00Z"));
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        const entry = await log(t, owner, {
            amount: 9,
            category: "Coffee",
            date: "2026-10-01",
            kind: "expense",
            repeat: { every: "week", interval: 2 },
        });

        expect(entry.repeat).toStrictEqual({ every: "week", interval: 2, until: null });
        const user = { connectionId: "test", scopes: ["ledger:read"], userId: owner.userId };
        const { charges } = await t.query(internal.mcpLedger.upcomingCharges, { user });
        expect(charges.find((charge) => charge.category === "Coffee")).toMatchObject({
            nextCharge: "2026-10-15",
            repeats: { cadence: "weekly", every: 2 },
        });
    });

    it("refuses a repeat that ends before the entry", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        await expect(
            log(t, owner, {
                amount: 9,
                category: "Coffee",
                date: "2026-10-09",
                kind: "expense",
                repeat: { every: "month", until: "2026-10-08" },
            })
        ).rejects.toThrow("until must not be before the entry's date");
    });

    it("creates a tag once and reuses it case-insensitively across entries", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);

        const first = await log(t, owner, {
            amount: 5,
            category: "Coffee",
            kind: "expense",
            tags: ["#Food", "food"],
        });
        const second = await log(t, owner, {
            amount: 6,
            category: "Coffee",
            kind: "expense",
            tags: ["FOOD"],
        });

        expect(first.tags).toStrictEqual(["Food"]);
        expect(second.tags).toStrictEqual(["Food"]);
        const tags = await t.run((ctx) => ctx.db.query("tags").collect());
        expect(tags.map((tag) => tag.name)).toStrictEqual(["Food"]);
        const links = await t.run((ctx) => ctx.db.query("transactionTags").collect());
        expect(links).toHaveLength(2);
        expect(new Set(links.map((link) => link.tagId))).toStrictEqual(new Set([tags[0]?.localId]));
        const user = { connectionId: "test", scopes: ["ledger:read"], userId: owner.userId };
        await expect(t.query(internal.mcpEntries.listTags, { user })).resolves.toStrictEqual([
            { entries: 2, id: tags[0]?.localId, name: "Food" },
        ]);
    });

    it("treats a different repeat on a retried key as a different request", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const args = {
            amount: 7,
            category: "Coffee",
            idempotencyKey: "repeat-one",
            kind: "expense",
            repeat: { every: "month" },
        } as const;

        const first = await log(t, owner, args);
        await expect(log(t, owner, { ...args, repeat: { every: "week" } })).rejects.toThrow(/already used/);
        await expect(log(t, owner, args)).resolves.toStrictEqual(first);
    });
});

describe("merchantId and details", () => {
    const latte: PushRows[number] = {
        ...caracasEntry,
        fields: {
            ...caracasEntry.fields,
            details: "with Ana",
            imageColor: "#123456",
            imageKey: "merchants/bluebottlecoffee.com",
        },
        localId: "latte",
    } as PushRows[number];
    const manager = (who: SeededIdentity) => ({
        connectionId: "test",
        scopes: ["ledger:manage"],
        userId: who.userId,
    });
    const saved = (t: TestClient, id: string) =>
        t.run(async (ctx) => {
            const rows = await ctx.db.query("transactions").collect();
            return rows.find((row) => row.localId === id);
        });

    it("points search at the entry with artwork, and logs that merchant with its own note", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        await authenticatedAs(t, owner).mutation(api.sync.push, { deviceId: "phone", rows: [latte] });
        // The newest entry has no artwork, so its id would log a bare merchant.
        await log(t, owner, { amount: 3, category: "Coffee", kind: "expense", note: "BLUE BOTTLE" });

        const { merchants } = await t.query(internal.mcpManagement.searchMerchants, {
            query: "blue bottle",
            user: manager(owner),
        });
        expect(merchants).toMatchObject([
            { displayName: "Blue Bottle", id: "latte", imageKey: "merchants/bluebottlecoffee.com" },
        ]);

        const entry = await log(t, owner, {
            amount: 6,
            details: " beans for the office ",
            kind: "expense",
            merchantId: "latte",
        });
        expect(entry).toMatchObject({
            category: "Coffee",
            details: "beans for the office",
            merchant: { imageKey: "merchants/bluebottlecoffee.com", name: "Blue Bottle" },
            note: "Blue Bottle",
        });
        await expect(saved(t, entry.id)).resolves.toMatchObject({
            details: "beans for the office",
            imageColor: "#123456",
            imageKey: "merchants/bluebottlecoffee.com",
            note: "Blue Bottle",
        });
    });

    it("moves an entry to another merchant without touching its category or note", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        await authenticatedAs(t, owner).mutation(api.sync.push, { deviceId: "phone", rows: [latte] });
        const entry = await log(t, owner, {
            amount: 6,
            category: "Groceries",
            details: "beans",
            kind: "expense",
            note: "BB store",
        });
        const change = { entryId: entry.id, expectedVersion: entry.version, user: manager(owner) };

        await expect(
            t.mutation(internal.mcpEntries.updateEntry, { ...change, merchantId: "latte", note: "Blue Bottle" })
        ).rejects.toThrow("not both");
        const moved = await t.mutation(internal.mcpEntries.updateEntry, { ...change, merchantId: "latte" });
        expect(moved).toMatchObject({
            category: "Groceries",
            details: "beans",
            merchant: { imageKey: "merchants/bluebottlecoffee.com", name: "Blue Bottle" },
        });
        const cleared = await t.mutation(internal.mcpEntries.updateEntry, {
            ...change,
            details: null,
            expectedVersion: moved.version,
        });
        expect(cleared.version).toBeGreaterThan(moved.version);
        await expect(saved(t, entry.id)).resolves.toMatchObject({
            categoryId: "groceries",
            details: null,
            imageKey: "merchants/bluebottlecoffee.com",
            note: "Blue Bottle",
        });
    });

    it("clears a merchant and never reads the category's name back as one", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        await authenticatedAs(t, owner).mutation(api.sync.push, { deviceId: "phone", rows: [latte] });
        const user = manager(owner);
        const before = await saved(t, "latte");
        const none = { merchant: { emoji: null, icon: null, imageKey: null, name: null }, note: "" };
        const update = (args: Omit<FunctionArgs<typeof internal.mcpEntries.updateEntry>, "entryId" | "user">) =>
            t.mutation(internal.mcpEntries.updateEntry, { ...args, entryId: "latte", user });

        const cleared = await update({ expectedVersion: before?.seq ?? 0, note: null });
        expect(cleared).toMatchObject({ ...none, amount: 4.5, category: "Coffee", details: "with Ana" });
        // Installed apps title the row by its note, so the category's name is what they must sync.
        await expect(saved(t, "latte")).resolves.toMatchObject({
            accountId: null,
            categoryId: "coffee",
            date: before?.date,
            imageColor: null,
            imageKey: null,
            note: "Coffee",
        });

        const refiled = await update({ categoryId: "groceries", expectedVersion: cleared.version });
        expect(refiled).toMatchObject({ ...none, category: "Groceries" });
        await expect(saved(t, "latte")).resolves.toMatchObject({ note: "Groceries" });
        await expect(t.query(internal.mcpLedger.searchTransactions, { user })).resolves.toMatchObject({
            entries: [{ category: "Groceries", id: "latte", note: "" }, { note: "Blue Bottle" }],
        });
        const { merchants } = await t.query(internal.mcpManagement.searchMerchants, { query: "", user });
        expect(merchants.map((merchant) => merchant.displayName)).toStrictEqual(["Blue Bottle"]);
        await expect(
            log(t, owner, { amount: 3, category: "Coffee", kind: "expense", merchantId: "latte" })
        ).rejects.toThrow("Merchant not found");

        const unfiled = await update({ categoryId: null, expectedVersion: refiled.version });
        expect(unfiled).toMatchObject({ ...none, category: null });
        await expect(saved(t, "latte")).resolves.toMatchObject({ note: "" });
    });

    it("keeps a merchant that shares its category's name when it has artwork", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const named = { ...latte, fields: { ...latte.fields, note: "Coffee" } } as PushRows[number];
        await authenticatedAs(t, owner).mutation(api.sync.push, { deviceId: "phone", rows: [named] });

        const moved = await t.mutation(internal.mcpEntries.updateEntry, {
            categoryId: "groceries",
            entryId: "latte",
            expectedVersion: (await saved(t, "latte"))?.seq ?? 0,
            user: manager(owner),
        });
        expect(moved).toMatchObject({ category: "Groceries", merchant: { name: "Coffee" }, note: "Coffee" });
    });

    it("applies a merchant rule to the picked merchant only when search showed that rule", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        await authenticatedAs(t, owner).mutation(api.sync.push, { deviceId: "phone", rows: [latte] });
        await t.mutation(internal.mcpManagement.setMerchantRule, {
            categoryId: "coffee",
            descriptor: "Blue Bottle",
            displayName: "Blue Bottle Coffee",
            icon: "Coffee02",
            user: manager(owner),
        });
        for (const scopes of [["ledger:write"], ["ledger:write", "ledger:manage"]]) {
            const user = { ...manager(owner), scopes };
            const {
                merchants: [shown],
            } = await t.query(internal.mcpManagement.searchMerchants, { query: "blue", user });
            const { merchant } = await t.mutation(internal.mcpEntries.logEntry, {
                amount: 6,
                kind: "expense",
                merchantId: shown?.id ?? "",
                user,
            });
            expect(merchant).toStrictEqual({
                emoji: shown?.emoji,
                icon: shown?.icon,
                imageKey: shown?.imageKey,
                name: shown?.displayName,
            });
            expect(merchant.name).toBe(scopes.includes("ledger:manage") ? "Blue Bottle Coffee" : "Blue Bottle");
        }
    });

    it("files a picked merchant under its own category once its entry is past the memory window", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        await t.run(async (ctx) => {
            const [row] = await ctx.db.query("transactions").collect();
            if (!row) {
                throw new Error("The ledger seeds one entry.");
            }
            const { _creationTime, _id, ...fields } = row;
            for (let index = 1; index <= MEMORY_WINDOW; index += 1) {
                await ctx.db.insert("transactions", {
                    ...fields,
                    localId: `other-${index}`,
                    note: "Other",
                    seq: row.seq + index,
                });
            }
        });

        await expect(log(t, owner, { amount: 6, kind: "expense", merchantId: "earlier" })).resolves.toMatchObject({
            category: "Coffee",
        });
    });

    it("refuses another person's merchant", async () => {
        const t = convexTest(schema, modules);
        const owner = await ledger(t);
        const stranger = await seedProUser(t);
        await authenticatedAs(t, stranger).mutation(api.sync.push, {
            deviceId: "other",
            rows: [categoryPush("coffee", "Coffee"), { ...latte, localId: "theirs" }],
        });

        await expect(
            log(t, owner, { amount: 6, category: "Coffee", kind: "expense", merchantId: "theirs" })
        ).rejects.toThrow("Merchant not found");
    });
});
