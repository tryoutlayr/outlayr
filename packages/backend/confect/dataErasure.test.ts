/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { BankingError } from "@outlayr/banking/provider";
import type { BankAccountRef } from "@outlayr/banking/provider";
import { bankingProviders } from "@outlayr/banking/registry";
import { seededCategoryId } from "@outlayr/money/category-rules";
import { storageComponent } from "@outlayr/storage/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import type { FunctionArgs } from "convex/server";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, components, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { photoKeyFor } from "./lib/photoKeys";
import { asIdentity, categoryPush, linkNotionAccount, modules, seedAuthUser, seedProUser } from "./test.helpers";
import type { SeededIdentity } from "./test.helpers";

type TestClient = TestConvex<typeof schema>;
type PushRows = FunctionArgs<typeof api.sync.push>["rows"];

const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";
const NEW = "7c1f0a52-4d6e-4b83-9a27-3e5d8f1b6c09";
const OFFLINE = "8d2e1b63-5f7a-4c94-8b38-4f6e9a2c7d1b";
const UNLISTED = "9e3f2c74-6a8b-4da5-9c49-5a7f0b3d8e2c";
const WORK = "5d2e7a14-93b8-4f61-8c0d-1e6b3f9a2c47";
const LOOK = { customColor: null, emoji: null, icon: null, imageColor: null, imageKey: null, name: "Secret profile" };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.UTC(2027, 0, 11, 12);

function harness() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    rateLimiterTest.register(t);
    t.registerComponent("storage", storageComponent.schema, storageComponent.modules);
    return t;
}

const { stripe } = bankingProviders;

beforeEach(() => {
    vi.useFakeTimers({ now: START });
    vi.stubEnv("PROFILE_SHARING", "true");
});

afterEach(() => {
    bankingProviders.stripe = stripe;
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

const settle = (t: TestClient) => t.finishAllScheduledFunctions(vi.runAllTimers);

const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** What was queued is lost, as when the server restarts halfway. */
const lose = (t: TestClient) => {
    const now = Date.now();
    // It also turns the fake clock back.
    vi.clearAllTimers();
    vi.setSystemTime(now);
    return t.run(async (ctx) => {
        for (const row of await ctx.db.system.query("_scheduled_functions").collect()) {
            if (row.state.kind === "pending") {
                await ctx.scheduler.cancel(row._id);
            }
        }
    });
};

function entry(
    localId: string,
    updatedAt: number,
    stamps: { imageKey?: string; restoredAt?: number } = {}
): Extract<PushRows[number], { table: "transactions" }> {
    const date = Date.UTC(2026, 5, 1);
    return {
        deletedAt: null,
        fields: {
            accountId: "checking",
            amount: 20,
            amountUsd: 20,
            categoryId: "food",
            currency: "USD",
            customColor: null,
            date,
            day: date,
            details: null,
            emoji: null,
            exchangeRate: 1,
            exchangeRateType: "official",
            icon: null,
            imageColor: null,
            imageKey: stamps.imageKey ?? null,
            income: false,
            month: date,
            note: `Secret ${localId}`,
            onceRecurring: false,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: 0,
        },
        localId,
        restoredAt: stamps.restoredAt,
        table: "transactions",
        updatedAt,
    };
}

const setting = (key: string, value: string, updatedAt: number): PushRows[number] => ({
    deletedAt: null,
    fields: { value },
    localId: key,
    table: "appMeta",
    updatedAt,
});

const registryRow = (profileId: string, updatedAt: number): PushRows[number] => ({
    deletedAt: null,
    fields: { ...LOOK, dateCreated: 1, sortOrder: 0 },
    localId: profileId,
    table: "profiles",
    updatedAt,
});

interface Device {
    readonly broughtAt?: number;
    readonly id: string;
    /** A build from before the erase, which says nothing about its clock. */
    readonly old?: boolean;
    readonly profileId?: string;
    /** How far its clock is ahead of the server's. */
    readonly runs?: number;
    readonly who: SeededIdentity;
}

const push = (t: TestClient, { broughtAt, id, old, profileId, runs = 0, who }: Device, rows: PushRows) =>
    asIdentity(t, who).mutation(api.sync.pushV2, {
        broughtAt,
        deviceId: id,
        profileId,
        rows,
        sentAt: old ? undefined : Date.now() + runs,
    });

const pull = async (t: TestClient, who: SeededIdentity, profileId?: string) =>
    (await asIdentity(t, who).query(api.sync.pullSince, { cursor: 0, profileId })).rows;

/** Without the starting categories the erase itself leaves. */
const live = async (t: TestClient, who: SeededIdentity, profileId?: string) =>
    (await pull(t, who, profileId))
        .filter((row) => row.deletedAt === null && row.table !== "appMeta" && row.deviceId !== "erased")
        .map((row) => row.localId)
        .sort();

const erase = (
    t: TestClient,
    who: SeededIdentity,
    before = Date.now(),
    starters: { id: string; name: string }[] = []
) => asIdentity(t, who).mutation(api.dataErasure.erase, { before, starters, userId: who.userId });

const emptied = (t: TestClient, who: SeededIdentity, before: number) =>
    asIdentity(t, who).query(api.dataErasure.emptied, { before, userId: who.userId });

/** Voice notes are kept under what the session token says, not under the account's id. */
const voiceKeyOf = (t: TestClient, who: SeededIdentity) =>
    asIdentity(t, who).run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier ?? "");

const jobs = (t: TestClient) => t.run((ctx) => ctx.db.query("dataErasures").collect());

async function share(t: TestClient, owner: SeededIdentity, member: SeededIdentity) {
    const { code } = await asIdentity(t, owner).mutation(api.profileSharing.createInvite, {
        look: LOOK,
        profileId: HOME,
    });
    await asIdentity(t, member).mutation(api.profileSharing.claim, { code });
}

async function storePhoto(t: TestClient, who: SeededIdentity, name: string) {
    const key = photoKeyFor(who.userId, name);
    await t.run(async (ctx) => {
        const storageId = await ctx.storage.store(new Blob(["photo"]));
        await ctx.db.insert("photoObjects", { key, storageId });
        await ctx.db.insert("photoSizes", { bytes: 5, key, userId: who.userId });
    });
    return key;
}

const photoKeys = (t: TestClient) =>
    t.run(async (ctx) => (await ctx.db.query("photoObjects").collect()).map((row) => row.key));

const linkBank = (t: TestClient, { userId }: SeededIdentity, accountId: string) =>
    t.run((ctx) =>
        ctx.db.insert("bankAccounts", {
            accountId,
            filesInto: "checking",
            institution: "Bank",
            kind: "cash",
            last4: "4242",
            linkedAt: Date.now(),
            name: "Checking",
            provider: "stripe",
            status: "active",
            userId,
        })
    );

/** Never the real one: every call lands here. */
function fakeStripe(disconnect: (ref: BankAccountRef) => Effect.Effect<void, BankingError>) {
    bankingProviders.stripe = {
        connect: stripe.connect.pipe(Config.map(Option.map((client) => ({ ...client, disconnect })))),
    };
}

describe("erasing everything", () => {
    it("leaves nothing readable, keeps the settings and touches nobody else", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const stranger = await seedAuthUser(t);
        const now = Date.now();
        await push(t, { id: "phone", who: owner }, [
            { ...categoryPush("food", "Secret food"), updatedAt: now },
            entry("lunch", now),
            setting("moneyGoal", "secret goal", now),
            setting("currency", "VES", now),
            // Only the web has these: no phone declares them.
            setting("rules", "secret rule", now),
            setting("recurring", "secret paused charge", now),
        ]);
        await push(t, { id: "other", who: stranger }, [entry("theirs", now)]);
        await t.run((ctx) =>
            ctx.db.insert("merchantRules", {
                categoryId: "food",
                currency: null,
                descriptor: "secret shop",
                displayName: "Secret shop",
                key: "secretshop",
                userId: owner.userId,
            })
        );
        pass(MINUTE);

        await erase(t, owner);
        await expect(emptied(t, owner, START + MINUTE)).resolves.toBeNull();
        await settle(t);

        await expect(emptied(t, owner, START + MINUTE)).resolves.toStrictEqual([]);
        const rows = await pull(t, owner);
        expect(JSON.stringify(rows).toLowerCase()).not.toContain("secret");
        await expect(live(t, owner)).resolves.toStrictEqual([]);
        expect(rows.find((row) => row.localId === "currency")?.fields).toStrictEqual({ value: "VES" });
        await expect(live(t, stranger)).resolves.toStrictEqual(["theirs"]);
        await expect(t.run((ctx) => ctx.db.query("merchantRules").collect())).resolves.toStrictEqual([]);
        await expect(jobs(t)).resolves.toStrictEqual([]);
    });

    it("refuses what an offline device wrote before it, and keeps what it wrote after", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const tablet: Device = { id: "tablet", who: owner };
        await push(t, tablet, [entry("synced", Date.now()), entry("edited", Date.now())]);
        pass(HOUR);
        await erase(t, owner);
        await settle(t);
        pass(HOUR);

        await push(t, tablet, [
            entry("unsent", START + MINUTE),
            entry("undone", START + MINUTE, { restoredAt: START + MINUTE }),
            entry("edited", Date.now()),
            setting("moneyGoal", "old goal", START + MINUTE),
            entry("new", Date.now()),
        ]);

        await expect(live(t, owner)).resolves.toStrictEqual(["new"]);
        const rows = await pull(t, owner);
        // The tombstone has to come back, or the tablet would go on showing its own copy.
        expect(rows.find((row) => row.localId === "unsent")?.deletedAt).toBeGreaterThan(START + MINUTE);
        expect(rows.find((row) => row.localId === "moneyGoal")?.fields).toStrictEqual({ value: null });
        expect(JSON.stringify(rows)).not.toContain("Secret unsent");
    });

    it("goes by the server's clock, not by a phone that is hours off", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const slow: Device = { id: "slow", runs: -2 * HOUR, who: owner };
        const fast: Device = { id: "fast", runs: 2 * HOUR, who: owner };
        const writtenBefore = Date.now();
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);

        await push(t, slow, [entry("after-on-slow", Date.now() - 2 * HOUR)]);
        await push(t, fast, [entry("before-on-fast", writtenBefore + 2 * HOUR)]);

        await expect(live(t, owner)).resolves.toStrictEqual(["after-on-slow"]);
    });

    it("refuses a clock that is not a number, which would let anything in", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await erase(t, owner);

        await expect(push(t, { id: "phone", runs: Number.NaN, who: owner }, [entry("old", 1)])).rejects.toThrow();
    });

    it("answers only the person who asked", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const other = await seedAuthUser(t);
        await push(t, { id: "phone", who: other }, [entry("theirs", START)]);
        pass(MINUTE);

        await expect(
            asIdentity(t, other).mutation(api.dataErasure.erase, { before: Date.now(), userId: owner.userId })
        ).rejects.toThrow("another account");
        await settle(t);
        await expect(live(t, other)).resolves.toStrictEqual(["theirs"]);
    });

    it("has nobody wait for an erase that never started", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await erase(t, owner, START);
        await settle(t);
        await expect(emptied(t, owner, START)).resolves.toStrictEqual([]);
        await expect(emptied(t, owner, START + 1)).rejects.toThrow("No erase to wait for");
    });

    it("erases only up to the moment the person asked, when the call arrives a day late", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const slow: Device = { id: "slow", runs: -2 * HOUR, who: owner };
        await push(t, slow, [entry("old", Date.now() - 2 * HOUR)]);
        pass(MINUTE);
        const asked = Date.now();
        pass(MINUTE);
        await push(t, slow, [entry("since", Date.now() - 2 * HOUR), entry("late", START + MINUTE / 2 - 2 * HOUR)]);
        pass(24 * HOUR);

        await erase(t, owner, asked);
        await settle(t);

        await expect(live(t, owner)).resolves.toStrictEqual(["since"]);
        // The same request again, as after an answer that got lost.
        await push(t, slow, [entry("newer", Date.now() - 2 * HOUR)]);
        await erase(t, owner, asked);
        await expect(emptied(t, owner, asked)).resolves.toStrictEqual([]);
        await settle(t);
        await expect(live(t, owner)).resolves.toStrictEqual(["newer", "since"]);
    });

    it("lets a phone that starts over bring the default categories back, and edit them", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const seed = (name: string, dateCreated: number, updatedAt = dateCreated): PushRows[number] => {
            const row = categoryPush("food", name);
            return { ...row, fields: { ...row.fields, dateCreated }, updatedAt };
        };
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [seed("Food", START), entry("lunch", START)]);
        pass(MINUTE);
        await erase(t, owner);
        await lose(t);
        // One before the server reached the old row, and one after.
        await push(t, phone, [seed("Food", Date.now())]);
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);
        await expect(live(t, owner)).resolves.toStrictEqual(["food"]);

        await erase(t, owner);
        await settle(t);
        await expect(live(t, owner)).resolves.toStrictEqual([]);
        await push(t, phone, [seed("Food", Date.now())]);
        // An offline tablet's edit of the category that was erased stays out.
        await push(t, { id: "tablet", who: owner }, [seed("Old food", START, START + 1)]);
        await push(t, phone, [seed("Renamed", Date.now(), Date.now() + 1)]);

        const food = (await pull(t, owner)).find((row) => row.localId === "food");
        expect(food).toMatchObject({ deletedAt: null, fields: { name: "Renamed" } });
        // Another phone holds the tombstone, which only a later restore beats.
        expect(food?.restoredAt).toBeGreaterThan(START + HOUR);
    });

    it("lets a starting category nobody edited in, whatever its age, but never over what the person did", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const [groceries, rent, fuel] = ["Groceries", "Rent", "Fuel"].map((name) => seededCategoryId(name, false));
        // The oldest version there is, as the web and phones send the ones they put back.
        const starter = (id: string | undefined): PushRows[number] => ({
            ...categoryPush(id ?? "", "Starter"),
            updatedAt: 0,
        });
        const deleted = (id: string | undefined): PushRows[number] => {
            const { fields, ...row } = categoryPush(id ?? "", "Mine");
            const now = Date.now();
            return { ...row, deletedAt: now, fields: { ...fields, dateCreated: now }, updatedAt: now };
        };
        const phone: Device = { id: "phone", who: owner };
        const web: Device = { id: "web", who: owner };
        await push(t, phone, [starter(groceries), starter(fuel)]);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);
        await push(t, phone, [deleted(fuel)]);

        // One was erased, one the account never held, and one was deleted since.
        await push(t, web, [starter(groceries), starter(rent), starter(fuel), starter("not-a-starting-one")]);
        const categories = (await pull(t, owner)).filter((row) => row.deletedAt === null).map((row) => row.localId);
        expect(categories).toHaveLength(13);
        expect(categories).toStrictEqual(expect.arrayContaining([groceries, rent]));
        expect(categories).not.toContain(fuel);

        await push(t, { ...web, profileId: WORK }, [starter(groceries)]);
        await expect(live(t, owner, WORK)).resolves.toStrictEqual([groceries]);
    });

    it("writes nothing when a device sends its tombstones back", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [entry("old", Date.now())]);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        const erased = await pull(t, owner);
        const { deletedAt = null, updatedAt = 0 } = erased.find((row) => row.localId === "old") ?? {};
        const { fields } = entry("old", 0);

        await push(t, phone, [{ ...entry("old", updatedAt), deletedAt, fields: { ...fields, note: "" } }]);
        await expect(pull(t, owner)).resolves.toStrictEqual(erased);
    });

    it("lets a backup restored since bring its rows back", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [entry("lunch", START)]);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);
        const restored = { ...phone, broughtAt: Date.now() };
        await push(t, restored, [entry("lunch", START), entry("dinner", START)]);
        await expect(live(t, owner)).resolves.toStrictEqual(["dinner", "lunch"]);

        // The phone has no stamp to send with it, and the row must not fall back into its tombstone.
        await push(t, restored, [entry("lunch", Date.now())]);
        await expect(live(t, owner)).resolves.toStrictEqual(["dinner", "lunch"]);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        await expect(live(t, owner)).resolves.toStrictEqual([]);
    });

    it("keeps a guest's older ledger when they sign in after it, from an old build too", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const tablet: Device = { id: "tablet", old: true, who: owner };
        await push(t, tablet, [entry("erased", START)]);
        pass(HOUR);
        await erase(t, owner);
        // While the erase is still going through the ledger, and after it.
        await push(t, { id: "guest-1", old: true, who: owner }, [entry("mine-1", START)]);
        await settle(t);
        pass(HOUR);
        await push(t, { broughtAt: Date.now(), id: "guest-2", who: owner }, [entry("mine-2", START)]);
        await push(t, { id: "guest-3", old: true, who: owner }, [entry("mine-3", START)]);
        await push(t, tablet, [entry("unsent", START + MINUTE), entry("erased", START + MINUTE)]);

        await expect(live(t, owner)).resolves.toStrictEqual(["mine-1", "mine-2", "mine-3"]);
    });

    it("takes few enough long notes at a time for a transaction to read", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const note = "x".repeat(100_000);
        const rows = Array.from({ length: 120 }, (_, n) => entry(`long-${n}`, START));
        for (let from = 0; from < rows.length; from += 20) {
            const page = rows.slice(from, from + 20).map((row) => ({ ...row, fields: { ...row.fields, note } }));
            await push(t, { id: "phone", who: owner }, page);
        }
        pass(MINUTE);
        await erase(t, owner);
        let left = rows.length;
        let most = 0;
        while (left > 0) {
            vi.advanceTimersToNextTimer();
            await t.finishInProgressScheduledFunctions();
            const now = (await live(t, owner)).length;
            most = Math.max(most, left - now);
            left = now;
        }

        expect(most * note.length).toBeLessThan(8 * 1024 * 1024);
    });

    it("has a phone whose clock is ahead wait for the erase the server took in", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const accepted = await erase(t, owner, Date.now() + HOUR);
        pass(MINUTE);
        await settle(t);

        expect(accepted).toBe(START);
        await expect(emptied(t, owner, START)).resolves.toStrictEqual([]);
    });

    it("goes on from the page it was cut off after", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const rows = Array.from({ length: 250 }, (_, n) => entry(`entry-${n}`, START));
        for (let start = 0; start < rows.length; start += 50) {
            await push(t, { id: "phone", who: owner }, rows.slice(start, start + 50));
        }
        pass(MINUTE);
        await erase(t, owner);
        const left = async () => (await live(t, owner)).length;
        while ((await left()) === rows.length) {
            vi.advanceTimersByTime(1);
            await t.finishInProgressScheduledFunctions();
        }
        await lose(t);
        await expect(left()).resolves.toBe(50);
        const [half] = await jobs(t);
        expect(half?.after).toBeGreaterThan(0);

        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);
        await expect(left()).resolves.toBe(0);
        await expect(jobs(t)).resolves.toStrictEqual([]);
    });

    it("finishes after being cut off halfway, and lets nothing back in meanwhile", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await push(t, { id: "phone", who: owner }, [entry("first", Date.now()), entry("second", Date.now())]);
        pass(MINUTE);
        await erase(t, owner);
        await lose(t);
        await expect(live(t, owner)).resolves.toStrictEqual(["first", "second"]);

        // An edit made before the row was reached must not carry it past the erase.
        pass(MINUTE);
        await push(t, { id: "phone", who: owner }, [entry("first", Date.now())]);
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        await expect(live(t, owner)).resolves.toStrictEqual([]);
        await expect(jobs(t)).resolves.toStrictEqual([]);
    });
});

describe("what comes from a device that has not heard of the erase", () => {
    const STARTER = seededCategoryId("Rent", false);
    const category = (name: string, updatedAt: number, dateCreated = 1): PushRows[number] => {
        const row = categoryPush(STARTER, name);
        return { ...row, fields: { ...row.fields, dateCreated }, updatedAt };
    };
    const plan = (amount: number, updatedAt: number): PushRows[number] => ({
        deletedAt: null,
        fields: { amount, categoryId: STARTER, currency: "USD", month: Date.UTC(2027, 0, 1) },
        localId: "rent:2027-01",
        table: "budgetPlans",
        updatedAt,
    });
    const values = async (t: TestClient, who: SeededIdentity) => {
        const rows = await pull(t, who);
        return Object.fromEntries(
            rows.flatMap(({ deletedAt, fields, localId }) =>
                deletedAt === null && fields.value !== null && localId.length < 36
                    ? [[localId, fields.value ?? fields.amount ?? fields.name]]
                    : []
            )
        );
    };

    it("never beats a setting changed or cleared since, even from a clock that runs ahead", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        const fast: Device = { id: "fast", runs: 2 * HOUR, who: owner };
        await push(t, phone, [setting("moneyGoal", "old", START), setting("recurring", "old", START)]);
        pass(MINUTE);
        const unsent = Date.now() + 2 * HOUR;
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);
        await push(t, phone, [
            setting("moneyGoal", "new", Date.now()),
            { ...setting("recurring", "", Date.now()), fields: { value: null } } as PushRows[number],
        ]);

        await push(t, fast, [setting("moneyGoal", "older", unsent), setting("recurring", "older", unsent)]);

        await expect(values(t, owner)).resolves.toStrictEqual({ moneyGoal: "new" });
        // The device takes what it is sent only if it is the newer one.
        const goal = (await pull(t, owner)).find((row) => row.localId === "moneyGoal");
        expect(goal?.updatedAt).toBeGreaterThan(unsent);
    });

    it("keeps an entry deleted since the erase deleted, with nothing left in it", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [entry("lunch", START)]);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);
        await push(t, phone, [{ ...entry("lunch", Date.now()), deletedAt: Date.now() }]);

        expect(JSON.stringify(await pull(t, owner))).not.toContain("Secret");
    });

    it("lets a plan for the same month be made again", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [plan(100, START)]);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);
        await push(t, phone, [plan(250, Date.now())]);

        await expect(values(t, owner)).resolves.toStrictEqual({ "rent:2027-01": 250 });
    });

    it.each(["reader", "web-tab"])("stays erased when an older build sends all of it again: %s", async (id) => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const ledger = [
            entry("lunch", START),
            category("Therapy", START),
            plan(100, START),
            setting("moneyGoal", "old", START),
        ];
        await push(t, { id: "phone", who: owner }, ledger);
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);
        pass(MINUTE);
        const reader: Device = { id, old: true, who: owner };

        // Turning sync off and on queues the whole ledger, and it had edited the plan before the erase.
        await push(t, reader, ledger);
        await push(t, reader, [plan(300, START + 1000), entry("lunch", Date.now())]);

        const rows = await pull(t, owner);
        expect(JSON.stringify(rows)).not.toMatch(/Secret|Therapy/);
        await expect(values(t, owner)).resolves.toStrictEqual({});
        // The web restores a backup under ids of its own.
        await push(t, reader, [entry("restored", Date.now())]);
        await expect(live(t, owner)).resolves.toContain("restored");
    });

    it("takes in a guest from an older build, with the starting category they renamed", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await push(t, { id: "phone", who: owner }, [entry("lunch", START), category("Therapy", START)]);
        pass(HOUR);
        await erase(t, owner);
        await settle(t);
        pass(HOUR);
        await push(t, { id: "guest", old: true, who: owner }, [
            entry("mine", START + MINUTE),
            category("Alquiler", START + MINUTE),
        ]);

        await expect(live(t, owner)).resolves.toContain("mine");
        const rent = (await pull(t, owner)).find((row) => row.localId === STARTER);
        expect(rent).toMatchObject({ deletedAt: null, fields: { name: "Alquiler" } });
    });

    it("judges each row by the clock its device had, not by the one it has when the erase gets there", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const slow: Device = { id: "slow", runs: -2 * HOUR, who: owner };
        await push(t, slow, [entry("old", Date.now() - 2 * HOUR)]);
        pass(MINUTE);
        const asked = Date.now();
        pass(MINUTE);
        await push(t, slow, [entry("since", Date.now() - 2 * HOUR)]);
        await erase(t, owner, asked);
        await lose(t);
        pass(MINUTE);
        await push(t, slow, [entry("during", Date.now() - 2 * HOUR)]);
        // The person sets the clock right.
        await push(t, { ...slow, runs: 0 }, [entry("fixed", Date.now())]);
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        await expect(live(t, owner)).resolves.toStrictEqual(["during", "fixed", "since"]);
    });

    // The skew the erase goes by was recorded before it, so a phone that sets its clock right is the harder case.
    it.each([2 * HOUR, 0])("keeps what it takes in while it erases, from a clock %i ms ahead by then", async (runs) => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const fast: Device = { id: "fast", runs: 2 * HOUR, who: owner };
        const old = Date.now() + 2 * HOUR;
        await push(t, fast, [entry("lunch", old), entry("dinner", old), plan(100, old), category("Therapy", old)]);
        pass(MINUTE);
        await erase(t, owner);
        await lose(t);
        pass(MINUTE);
        const since = Date.now() + runs;
        await push(t, { ...fast, runs }, [
            entry("lunch", since, { restoredAt: since }),
            plan(250, since),
            { ...category("Rent", since, since), deletedAt: since } as PushRows[number],
        ]);
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        await expect(live(t, owner)).resolves.toStrictEqual(["lunch", "rent:2027-01"]);
        const rent = (await pull(t, owner)).find((row) => row.localId === STARTER);
        expect(rent?.deletedAt).not.toBeNull();
    });

    it("lets a second erase take a setting that an old value from a fast clock was refused over", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        const fast: Device = { id: "fast", runs: 2 * HOUR, who: owner };
        await push(t, phone, [setting("moneyGoal", "old", START)]);
        const unsent = Date.now() + 2 * HOUR;
        pass(MINUTE);
        const asked = Date.now();
        pass(MINUTE);
        // One set before the erase gets to the server, and one after it.
        await push(t, phone, [setting("recurring", "since", Date.now())]);
        await erase(t, owner, asked);
        await settle(t);
        pass(MINUTE);
        await push(t, phone, [setting("moneyGoal", "new", Date.now())]);
        await push(t, fast, [setting("moneyGoal", "older", unsent), setting("recurring", "older", unsent)]);
        await expect(values(t, owner)).resolves.toStrictEqual({ moneyGoal: "new", recurring: "since" });
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);

        await expect(values(t, owner)).resolves.toStrictEqual({});
    });

    it("scrubs a photo path of the first versions when it reaches a row before the erase does", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [entry("lunch", START)]);
        await t.run(async (ctx) => {
            for (const row of await ctx.db.query("transactions").collect()) {
                await ctx.db.patch(row._id, { imageUri: "file:///secret.jpg" });
            }
        });
        pass(MINUTE);
        await push(t, phone, [{ ...entry("lunch", START + 1), deletedAt: START + 1 }]);
        pass(MINUTE);
        await erase(t, owner);
        await lose(t);
        await push(t, phone, [entry("lunch", START + 2)]);
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        expect(JSON.stringify(await t.run((ctx) => ctx.db.query("transactions").collect()))).not.toContain("secret");
    });
});

describe("the starting categories", () => {
    const FUEL = seededCategoryId("Fuel", false);
    const RENT = seededCategoryId("Rent", false);

    it("are there again without any device, in the language it was asked in", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await push(t, { id: "phone", who: owner }, [
            { ...categoryPush(RENT, "Therapy"), updatedAt: START },
            { ...categoryPush(FUEL, "Fuel"), deletedAt: START, updatedAt: START },
            { ...categoryPush("custom", "Custom"), updatedAt: START },
        ]);
        pass(MINUTE);
        await erase(t, owner, Date.now(), [{ id: RENT, name: "Alquiler" }]);
        await settle(t);

        const rows = (await pull(t, owner)).filter((row) => row.deletedAt === null);
        expect(rows).toHaveLength(14);
        expect(rows.find((row) => row.localId === RENT)?.fields).toMatchObject({ name: "Alquiler", preset: "Rent" });
        expect(rows.find((row) => row.localId === FUEL)?.fields).toMatchObject({ name: "Fuel", preset: "Fuel" });
    });

    it("lose to what the person did to them since, and not to a device that has not heard", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const slow: Device = { id: "slow", runs: -2 * HOUR, who: owner };
        const old = (id: string, name: string, updatedAt: number) => ({ ...categoryPush(id, name), updatedAt });
        await push(t, { id: "tablet", who: owner }, [old(RENT, "Therapy", START), old(FUEL, "Drives", START)]);
        pass(MINUTE);
        const asked = Date.now();
        pass(MINUTE);
        const since = Date.now() - 2 * HOUR;
        pass(HOUR);
        await erase(t, owner, asked);
        await settle(t);
        const seeded = (await pull(t, owner)).find((row) => row.localId === FUEL);

        // Both devices were offline: one starts over with the erase, the other still shows what was erased.
        const own = (id: string, name: string, dateCreated: number, updatedAt: number) => {
            const row = categoryPush(id, name);
            return { ...row, fields: { ...row.fields, dateCreated }, updatedAt };
        };
        await push(t, slow, [
            { ...own(RENT, "Rent", since, since), deletedAt: since },
            own(FUEL, "My fuel", Number(seeded?.fields["dateCreated"]), since),
        ]);
        await push(t, { id: "tablet", who: owner }, [
            old(RENT, "Therapy", Date.now()),
            { ...old(FUEL, "Drives", Date.now()), deletedAt: Date.now() },
        ]);

        const rows = await pull(t, owner);
        expect(rows.find((row) => row.localId === RENT)?.deletedAt).not.toBeNull();
        expect(rows.find((row) => row.localId === FUEL)).toMatchObject({
            deletedAt: null,
            fields: { name: "My fuel" },
        });
        expect(JSON.stringify(rows)).not.toMatch(/Therapy|Drives/);
    });
});

describe("a shared profile", () => {
    it("survives a member who calls the erase themselves", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const member = await seedAuthUser(t);
        await push(t, { id: "owner", profileId: HOME, who: owner }, [entry("rent", Date.now())]);
        await share(t, owner, member);
        await push(t, { id: "member", profileId: HOME, who: member }, [entry("groceries", Date.now())]);
        await push(t, { id: "member", who: member }, [entry("own", Date.now())]);
        pass(MINUTE);

        await erase(t, member);
        await settle(t);

        await expect(live(t, member)).resolves.toStrictEqual([]);
        await expect(live(t, owner, HOME)).resolves.toStrictEqual(["groceries", "rent"]);
        // The member can go on in it, and nothing they had not sent yet is lost to the others.
        await push(t, { id: "member", profileId: HOME, who: member }, [entry("unsent", START)]);
        await expect(live(t, owner, HOME)).resolves.toStrictEqual(["groceries", "rent", "unsent"]);
    });

    it("is left out for its owner too, even after everyone left, while the owner's other profiles go", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const member = await seedAuthUser(t);
        const shared = await storePhoto(t, owner, "shared.jpg");
        const own = await storePhoto(t, owner, "own.jpg");
        await push(t, { id: "phone", who: owner }, [
            registryRow(HOME, Date.now()),
            registryRow(WORK, Date.now()),
            entry("personal", Date.now(), { imageKey: own }),
        ]);
        await push(t, { id: "phone", profileId: WORK, who: owner }, [entry("invoice", Date.now())]);
        await push(t, { id: "phone", profileId: HOME, who: owner }, [entry("rent", Date.now(), { imageKey: shared })]);
        await share(t, owner, member);
        await asIdentity(t, member).mutation(api.profileSharing.leave, { profileId: HOME });
        pass(MINUTE);

        await erase(t, owner);
        await settle(t);

        await expect(live(t, owner)).resolves.toStrictEqual([HOME]);
        await expect(live(t, owner, HOME)).resolves.toStrictEqual(["rent"]);
        await expect(live(t, owner, WORK)).resolves.toStrictEqual([]);
        await expect(photoKeys(t)).resolves.toStrictEqual([shared]);
    });

    it("counts as shared when the one member deleted their account", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const member = await seedAuthUser(t);
        await push(t, { id: "phone", profileId: HOME, who: owner }, [entry("rent", Date.now())]);
        await share(t, owner, member);
        await t.run(async (ctx) => {
            for (const row of await ctx.db.query("profileMembers").collect()) {
                await ctx.db.delete(row._id);
            }
        });
        pass(MINUTE);

        await erase(t, owner);
        await settle(t);

        await expect(live(t, owner, HOME)).resolves.toStrictEqual(["rent"]);
    });
});

describe("a profile being erased", () => {
    async function halfway(t: TestClient) {
        const owner = await seedProUser(t);
        const friend = await seedAuthUser(t);
        await push(t, { id: "phone", who: owner }, [registryRow(HOME, START)]);
        await push(t, { id: "phone", profileId: HOME, who: owner }, [entry("rent", START)]);
        pass(MINUTE);
        await erase(t, owner);
        await lose(t);
        return { friend, owner };
    }

    it("is known to a phone that has only that profile open, and not to anyone in a shared one", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const member = await seedAuthUser(t);
        await push(t, { id: "phone", who: owner }, [registryRow(HOME, START), registryRow(WORK, START)]);
        await push(t, { id: "phone", profileId: HOME, who: owner }, [entry("rent", START)]);
        // Made on a phone that has not been in Personal since, which is what sends its row.
        await push(t, { id: "phone", profileId: UNLISTED, who: owner }, [entry("lunch", START)]);
        await share(t, owner, member);
        const heard = async (who: SeededIdentity, profileId: string) =>
            (await asIdentity(t, who).query(api.sync.pullSinceV2, { compact: 2, cursor: 0, profileId }))?.erasedAt;
        pass(MINUTE);
        const at = Date.now();
        await erase(t, owner);
        await settle(t);

        await expect(heard(owner, WORK)).resolves.toBe(at);
        await expect(heard(owner, UNLISTED)).resolves.toBe(at);
        await expect(heard(owner, HOME)).resolves.toBeUndefined();
        await expect(heard(member, HOME)).resolves.toBeUndefined();
        // From a phone whose clock is behind: it looks older than the erase.
        await push(t, { id: "new", runs: -HOUR, who: owner }, [registryRow(NEW, Date.now() - HOUR)]);
        await expect(heard(owner, NEW)).resolves.toBeUndefined();
        // The server met this one after the erase, so only the phone knows when it was made.
        await push(t, { id: "offline", profileId: OFFLINE, who: owner }, [entry("coffee", START)]);
        await expect(heard(owner, OFFLINE)).resolves.toBe(at);
    });

    it("lets nobody in until it is empty", async () => {
        const t = harness();
        const { friend, owner } = await halfway(t);

        await expect(
            asIdentity(t, owner).mutation(api.profileSharing.createInvite, { look: LOOK, profileId: HOME })
        ).rejects.toMatchObject({ data: { code: "PROFILE_DELETED" } });
        // One that was made by a server that had not learned to refuse.
        await t.run((ctx) =>
            ctx.db.insert("profileInvites", {
                claimedAt: null,
                code: "ABCD2345",
                createdAt: Date.now(),
                expiresAt: Date.now() + HOUR,
                look: LOOK,
                ownerId: owner.userId,
                profileId: HOME,
            })
        );
        await expect(
            asIdentity(t, friend).mutation(api.profileSharing.claim, { code: "ABCD2345" })
        ).resolves.toMatchObject({ status: "invalid" });
    });

    it("is left alone from the moment someone is in it", async () => {
        const t = harness();
        const { friend, owner } = await halfway(t);
        await t.run((ctx) =>
            ctx.db.insert("profileMembers", {
                joinedAt: Date.now(),
                leftAt: null,
                look: LOOK,
                memberId: friend.userId,
                ownerId: owner.userId,
                profileId: HOME,
            })
        );
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        await expect(live(t, friend, HOME)).resolves.toStrictEqual(["rent"]);
        await push(t, { id: "phone", profileId: HOME, who: owner }, [entry("unsent", START)]);
        await expect(live(t, friend, HOME)).resolves.toStrictEqual(["rent", "unsent"]);
    });
});

describe("photos", () => {
    /** A bucket with what is in it, and whether it answers. */
    function fakeBucket() {
        const bucket = { down: false, held: new Set<string>() };
        for (const [name, value] of Object.entries({
            S3_ACCESS_KEY_ID: "key",
            S3_BUCKET: "photos",
            S3_ENDPOINT: "https://bucket.test",
            S3_REGION: "us-east-1",
            S3_SECRET_ACCESS_KEY: "secret",
            STORAGE_PROVIDER: "s3",
        })) {
            vi.stubEnv(name, value);
        }
        vi.stubGlobal("fetch", async ({ method, url }: Request) => {
            const key = [...bucket.held].find((held) => new URL(url).pathname.endsWith(held));
            if (bucket.down) {
                return new Response(null, { status: 403 });
            }
            if (method === "DELETE") {
                bucket.held.delete(key ?? "");
                return new Response(null, { status: 204 });
            }
            return key === undefined
                ? new Response(null, { status: 404 })
                : new Response(null, { headers: { "content-length": "5", etag: '"etag"' }, status: 200 });
        });
        return bucket;
    }

    const sizes = (t: TestClient) =>
        t.run(async (ctx) => (await ctx.db.query("photoSizes").collect()).map((row) => row.key));

    /** A minute, which is enough for the erase and not for a bucket that is down. */
    const drainSoon = async (t: TestClient) => {
        for (let turn = 0; turn < 60; turn += 1) {
            vi.advanceTimersByTime(MINUTE / 60);
            await t.finishInProgressScheduledFunctions();
        }
    };

    const cron = async (t: TestClient) => {
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);
    };

    it("are remembered until the bucket no longer has them", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const bucket = fakeBucket();
        const key = photoKeyFor(owner.userId, "secret.jpg");
        bucket.held.add(key);
        await t.run((ctx) => ctx.db.insert("photoSizes", { bytes: 5, key, userId: owner.userId }));
        await push(t, { id: "phone", who: owner }, [entry("lunch", START, { imageKey: key })]);
        pass(MINUTE);
        bucket.down = true;
        await erase(t, owner);
        await settle(t);
        await cron(t);
        await expect(sizes(t)).resolves.toStrictEqual([key]);

        bucket.down = false;
        await cron(t);
        await cron(t);
        expect([...bucket.held]).toStrictEqual([]);
        await expect(sizes(t)).resolves.toStrictEqual([]);
    });

    it("go again when a link handed out before the erase is used after it", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const bucket = fakeBucket();
        const { key } = await asIdentity(t, owner).mutation(api.photos.requestUpload, { name: "secret.jpg" });
        pass(MINUTE);
        await erase(t, owner);
        await drainSoon(t);
        bucket.held.add(key);
        await settle(t);
        await cron(t);
        await cron(t);

        expect([...bucket.held]).toStrictEqual([]);
        await expect(sizes(t)).resolves.toStrictEqual([]);
    });

    it("stay when a row that is not erased names them by then", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const bucket = fakeBucket();
        const key = photoKeyFor(owner.userId, "receipt.jpg");
        bucket.held.add(key);
        await t.run((ctx) => ctx.db.insert("photoSizes", { bytes: 5, key, userId: owner.userId }));
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [entry("lunch", START, { imageKey: key })]);
        pass(MINUTE);
        bucket.down = true;
        await erase(t, owner);
        await settle(t);
        await push(t, { ...phone, broughtAt: Date.now() }, [entry("lunch", START, { imageKey: key })]);
        bucket.down = false;
        await cron(t);
        await cron(t);

        expect([...bucket.held]).toStrictEqual([key]);
        await expect(sizes(t)).resolves.toStrictEqual([key]);
    });

    it("stay when an entry takes one while the bucket is still being asked to delete it", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const bucket = fakeBucket();
        const key = photoKeyFor(owner.userId, "receipt.jpg");
        bucket.held.add(key);
        await t.run((ctx) => ctx.db.insert("photoSizes", { bytes: 5, key, userId: owner.userId }));
        const phone: Device = { id: "phone", who: owner };
        await push(t, phone, [entry("lunch", START, { imageKey: key })]);
        pass(MINUTE);
        bucket.down = true;
        await erase(t, owner);
        await drainSoon(t);
        await push(t, { ...phone, broughtAt: Date.now() }, [entry("lunch", START, { imageKey: key })]);
        bucket.down = false;
        await settle(t);
        await cron(t);

        expect([...bucket.held]).toStrictEqual([key]);
    });

    it("stay when an entry takes one just before the bucket is asked to delete it", async () => {
        const eraseFor = async (turns: number) => {
            const t = harness();
            const owner = await seedAuthUser(t);
            const bucket = fakeBucket();
            const key = photoKeyFor(owner.userId, "receipt.jpg");
            bucket.held.add(key);
            await t.run((ctx) => ctx.db.insert("photoSizes", { bytes: 5, key, userId: owner.userId }));
            pass(MINUTE);
            await erase(t, owner);
            let turn = 0;
            for (; turn < turns && bucket.held.has(key); turn += 1) {
                vi.advanceTimersToNextTimer();
                await t.finishInProgressScheduledFunctions();
            }
            const take = () => push(t, { id: "phone", who: owner }, [entry("lunch", Date.now(), { imageKey: key })]);
            return { held: () => [...bucket.held].length, take, t, turn };
        };
        const { turn: last } = await eraseFor(100);
        for (const early of [1, 2, 3]) {
            const { held, t, take } = await eraseFor(last - early);
            expect(held()).toBe(1);
            await take();
            await settle(t);
            expect(held()).toBe(1);
        }
    });

    it("can't be opened from the moment of the erase, but for one an entry since then has", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const bucket = fakeBucket();
        const [gone, kept] = ["gone.jpg", "kept.jpg"].map((name) => photoKeyFor(owner.userId, name));
        const phone: Device = { id: "phone", who: owner };
        for (const imageKey of [gone, kept]) {
            bucket.held.add(imageKey);
            await t.run((ctx) => ctx.db.insert("photoSizes", { bytes: 5, key: imageKey, userId: owner.userId }));
            await push(t, phone, [entry(imageKey, START, { imageKey })]);
        }
        const readable = async () =>
            (await asIdentity(t, owner).mutation(api.photos.readUrls, { keys: [gone, kept] })).map(({ key }) => key);
        await expect(readable()).resolves.toStrictEqual([gone, kept]);
        pass(MINUTE);
        bucket.down = true;
        await erase(t, owner);
        await expect(readable()).resolves.toStrictEqual([]);
        await push(t, { ...phone, broughtAt: Date.now() }, [entry("since", START, { imageKey: kept })]);
        await expect(readable()).resolves.toStrictEqual([kept]);
        await settle(t);

        await expect(readable()).resolves.toStrictEqual([kept]);
    });
});

describe("what is connected", () => {
    it("ends assistants, webhooks and public links, and leaves those made since", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const connect = (hash: string) =>
            t.run(async (ctx) => {
                await ctx.runMutation(components.mcp.grants.createApiKey, {
                    hash,
                    name: hash,
                    resource: "https://example.convex.site/mcp",
                    scopes: ["ledger:write"],
                    userId: owner.userId,
                });
                await ctx.db.insert("webhookTokens", {
                    createdAt: Date.now(),
                    hint: hash,
                    tokenHash: hash,
                    userId: owner.userId,
                });
            });
        for (let n = 0; n < 8; n += 1) {
            await connect(`old-${n}`);
        }
        pass(MINUTE);
        const asked = Date.now();
        pass(MINUTE);
        await connect("new");

        await erase(t, owner, asked);
        await settle(t);

        const left = await t.run(async (ctx) => ({
            grants: (await ctx.runQuery(components.mcp.grants.list, { userId: owner.userId })).map(({ name }) => name),
            tokens: (await ctx.db.query("webhookTokens").collect()).map(({ hint }) => hint),
        }));
        expect(left).toStrictEqual({ grants: ["new"], tokens: ["new"] });
    });

    it("erases the ledger while a bank and Notion are down, and tries both again", async () => {
        vi.stubEnv("STRIPE_BANKING_WEBHOOK_SECRET", "whsec_banking_test");
        vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_banking");
        vi.stubEnv("NOTION_CLIENT_ID", "notion-client");
        vi.stubEnv("NOTION_CLIENT_SECRET", "notion-secret");
        const t = harness();
        const owner = await seedAuthUser(t);
        await linkBank(t, owner, "acct_old");
        await linkNotionAccount(t, owner.userId);
        await push(t, { id: "phone", who: owner }, [entry("lunch", Date.now())]);
        let down = true;
        const ended: string[] = [];
        fakeStripe((ref) => {
            if (down) {
                return Effect.fail(
                    new BankingError({ operation: "disconnect", provider: "stripe", reason: "transport" })
                );
            }
            ended.push(ref.id);
            return Effect.void;
        });
        const notion = vi.fn(async () => Response.json({}, { status: down ? 503 : 200 }));
        vi.stubGlobal("fetch", notion);
        pass(MINUTE);

        await erase(t, owner);
        await settle(t);

        await expect(live(t, owner)).resolves.toStrictEqual([]);
        await expect(emptied(t, owner, START + MINUTE)).resolves.toStrictEqual([]);
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toStrictEqual([]);
        await expect(jobs(t)).resolves.toMatchObject([{ banks: [{ accountId: "acct_old" }], stage: "services" }]);

        down = false;
        pass(24 * HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        expect(ended).toStrictEqual(["acct_old"]);
        expect(notion).toHaveBeenCalledTimes(2);
        await expect(jobs(t)).resolves.toStrictEqual([]);
    });

    it.each([
        { asked: [], releasing: undefined, state: "nothing left to ask its provider" },
        { asked: ["acct_old"], releasing: true, state: "its connection still to end" },
    ])("erases an account whose plan ended, records and all, with $state", async ({ asked, releasing }) => {
        vi.stubEnv("STRIPE_BANKING_WEBHOOK_SECRET", "whsec_banking_test");
        vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_banking");
        const t = harness();
        const owner = await seedAuthUser(t);
        const id = await linkBank(t, owner, "acct_old");
        await t.run(async (ctx) => {
            await ctx.db.patch(id, { lapsedAt: START, releasing, status: "disconnected" });
            await ctx.db.insert("bankEntries", {
                amount: 1,
                bankAccountId: id,
                date: START,
                key: "bank:stripe:tx_1",
                localId: "tx-1",
                note: "Coffee",
                origin: "filed",
                status: "posted",
                userId: owner.userId,
                written: { amount: 1, date: START, note: "Coffee" },
            });
        });
        const ended: string[] = [];
        fakeStripe((ref) => {
            ended.push(ref.id);
            return Effect.void;
        });
        pass(MINUTE);

        await erase(t, owner);
        await settle(t);

        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toStrictEqual([]);
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toStrictEqual([]);
        expect(ended).toStrictEqual(asked);
    });

    it("hands out no automation from before it while it still has them, and does the ones since", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const receive = (note: string) =>
            t.run((ctx) =>
                ctx.db.insert("inboundWrites", {
                    receivedAt: Date.now(),
                    userId: owner.userId,
                    write: { amount: 5, date: START, income: false, note },
                })
            );
        await receive("old");
        pass(MINUTE);
        await erase(t, owner);
        pass(MINUTE);
        await receive("new");
        const waiting = await asIdentity(t, owner).query(api.webhooks.inbox, {});
        expect(waiting.map(({ write }) => write.note)).toStrictEqual(["new"]);
    });

    it("ends a public link and a webhook the person was using", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const app = asIdentity(t, owner);
        const token = "a".repeat(40);
        await app.mutation(api.webhooks.setInboundToken, { token });
        const { slug } = await app.mutation(api.sharedReports.publish, {
            expires: "never",
            report: {
                columns: [],
                currency: "USD",
                grouping: "month",
                measure: "spending",
                name: "Secret report",
                rise: null,
                rows: [],
                rowsBy: "category",
                totals: { average: 0, change: null, total: 0, values: [] },
                unit: "amount",
            },
            reportId: "report-1",
        });
        const post = async () => {
            const { status } = await t.fetch("/hooks/in", {
                body: JSON.stringify({ amount: 5, currency: "USD", kind: "expense", note: "coffee" }),
                headers: { Authorization: `Bearer ${token}` },
                method: "POST",
            });
            return status;
        };
        await expect(post()).resolves.toBe(202);
        await expect(t.query(api.sharedReports.view, { slug })).resolves.not.toBeNull();
        pass(MINUTE);
        await erase(t, owner);
        await settle(t);

        await expect(post()).resolves.toBe(401);
        await expect(t.query(api.sharedReports.view, { slug })).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.query("inboundWrites").collect())).resolves.toStrictEqual([]);
    });

    it("keeps the Notion link and the voice notes made since", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await linkNotionAccount(t, owner.userId, "old-token");
        const tokenIdentifier = await voiceKeyOf(t, owner);
        const speak = (captureId: string) =>
            t.run(async (ctx) => {
                const threadId = await ctx.db.insert("voiceThreads", { userId: tokenIdentifier });
                await ctx.db.insert("voiceTurns", { order: 0, said: captureId, threadId });
                await ctx.db.insert("voiceCaptures", { captureId, reuses: 0, userId: tokenIdentifier });
            });
        await speak("old");
        pass(MINUTE);
        await erase(t, owner);
        pass(MINUTE);
        await linkNotionAccount(t, owner.userId, "new-token");
        await speak("new");
        await settle(t);

        const left = await t.run(async (ctx) => ({
            captures: (await ctx.db.query("voiceCaptures").collect()).map((row) => row.captureId),
            links: (
                await ctx.runQuery(components.betterAuth.adapter.findMany, {
                    model: "account",
                    paginationOpts: { cursor: null, numItems: 10 },
                    where: [{ field: "providerId", value: "notion" }],
                })
            ).page.length,
            turns: (await ctx.db.query("voiceTurns").collect()).map((row) => row.said),
        }));
        expect(left).toStrictEqual({ captures: ["new"], links: 1, turns: ["new"] });
    });

    it("tells the phone once the ledger is empty, however long the chats take", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        await push(t, { id: "phone", who: owner }, [entry("lunch", START)]);
        pass(MINUTE);
        const at = await erase(t, owner);
        await expect(emptied(t, owner, at)).resolves.toBeNull();
        while ((await jobs(t))[0]?.stage !== "account") {
            vi.advanceTimersToNextTimer();
            await t.finishInProgressScheduledFunctions();
        }
        await expect(emptied(t, owner, at)).resolves.toStrictEqual([]);
        await expect(live(t, owner)).resolves.toStrictEqual([]);
    });

    it("is not done until the chats and the voice notes are gone too", async () => {
        const t = harness();
        const owner = await seedAuthUser(t);
        const voiceKey = await voiceKeyOf(t, owner);
        const other = await seedAuthUser(t);
        const chat = (userId: string, threadId: string, profileId: string | null) => ({
            activity: { length: 0, revision: 0 },
            lastActiveAt: START,
            message: { length: 0, revision: 0 },
            profileId,
            saved: 0,
            threadId,
            userId,
            waiting: 0,
        });
        await t.run(async (ctx) => {
            // Personal, a profile of their own, and one somebody else shares with them.
            for (let n = 0; n < 25; n += 1) {
                const profileId = [null, WORK, HOME][n % 3] ?? null;
                await ctx.db.insert("oriChats", chat(owner.userId, `thread-${n}`, profileId));
            }
            // Of the person who shares that one.
            await ctx.db.insert("oriChats", chat(other.userId, "thread-0", HOME));
            await ctx.db.insert("voiceThreads", { userId: voiceKey });
        });
        pass(MINUTE);
        await erase(t, owner);
        await lose(t);
        pass(HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);

        const left = await t.run(async (ctx) => [
            ...(await ctx.db.query("oriChats").collect()),
            ...(await ctx.db.query("voiceThreads").collect()),
        ]);
        expect(left.map(({ userId }) => userId)).toStrictEqual([other.userId]);
        await expect(jobs(t)).resolves.toStrictEqual([]);
    });

    it("keeps a token it can't open while the server may be set up wrong", async () => {
        vi.stubEnv("NOTION_CLIENT_ID", "notion-client");
        vi.stubEnv("NOTION_CLIENT_SECRET", "notion-secret");
        vi.stubEnv("BETTER_AUTH_SECRET", "the-right-secret-of-this-server-0123456789");
        const t = harness();
        const owner = await seedAuthUser(t);
        await linkNotionAccount(t, owner.userId);
        const notion = vi.fn(async () => Response.json({}));
        vi.stubGlobal("fetch", notion);
        pass(MINUTE);
        await erase(t, owner);
        vi.stubEnv("BETTER_AUTH_SECRET", "a-wrong-secret-someone-deployed-0123456789");
        await settle(t);
        expect(notion).not.toHaveBeenCalled();
        await expect(jobs(t)).resolves.toMatchObject([{ stage: "services" }]);

        vi.stubEnv("BETTER_AUTH_SECRET", "the-right-secret-of-this-server-0123456789");
        pass(24 * HOUR);
        await t.mutation(internal.dataErasure.resume, {});
        await settle(t);
        expect(notion).toHaveBeenCalledOnce();
        await expect(jobs(t)).resolves.toStrictEqual([]);
    });

    it("drops a token that still doesn't open after a week, and says so", async () => {
        vi.stubEnv("NOTION_CLIENT_ID", "notion-client");
        vi.stubEnv("NOTION_CLIENT_SECRET", "notion-secret");
        vi.stubEnv("BETTER_AUTH_SECRET", "the-right-secret-of-this-server-0123456789");
        const t = harness();
        const owner = await seedAuthUser(t);
        await linkNotionAccount(t, owner.userId);
        const logged = vi.spyOn(console, "error").mockReturnValue();
        pass(MINUTE);
        await erase(t, owner);
        vi.stubEnv("BETTER_AUTH_SECRET", "a-wrong-secret-someone-deployed-0123456789");
        await settle(t);
        const began = Date.now();
        while ((await jobs(t)).length > 0 && Date.now() - began < 30 * 24 * HOUR) {
            pass(HOUR);
            await t.mutation(internal.dataErasure.resume, {});
            await settle(t);
        }

        const days = (Date.now() - began) / (24 * HOUR);
        expect(days).toBeGreaterThanOrEqual(7);
        expect(days).toBeLessThan(10);
        expect(logged.mock.lastCall?.join(" ")).toContain("gave up");
        logged.mockRestore();
    });
});
