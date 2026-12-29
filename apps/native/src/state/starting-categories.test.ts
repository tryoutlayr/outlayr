import type { DefaultFunctionArgs, FunctionReference } from "convex/server";
import { makeFunctionReference } from "convex/server";
import { eq, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it, test, vi } from "vite-plus/test";

import { asCloudCall } from "@/lib/fake-cloud";

import { authenticatedAs, seedProUser, syncHarness } from "../../../../packages/backend/confect/test.helpers";
import type { SeededIdentity } from "../../../../packages/backend/confect/test.helpers";

let mockServer: ReturnType<typeof syncHarness>;
let mockAccount: SeededIdentity;
let mockProfile: string | undefined;

vi.mock("expo-localization", () => ({
    getCalendars: () => [{ timeZone: "America/Caracas" }],
    getLocales: () => [{ currencyCode: "USD", languageCode: "en", languageTag: "en-US" }],
}));
vi.mock("@/data/owed-erase", () => ({ owedErasers: () => [] }));
vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => mockProfile,
}));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudMutation: (path: string, args: DefaultFunctionArgs) =>
        asCloudCall(() =>
            authenticatedAs(mockServer, mockAccount).mutation(makeFunctionReference<"mutation">(path), args)
        )(),
    cloudQuery: (query: FunctionReference<"query">, args: DefaultFunctionArgs) =>
        asCloudCall(() => authenticatedAs(mockServer, mockAccount).query(query, args))(),
}));

import { Meta } from "@/data/app-meta-core";
import { bootstrapLocalData } from "@/data/bootstrap";
import { seededCategoryId } from "@/data/categories-core";
import { eraseLedger } from "@/data/erase-core";
import { completeAdoption } from "@/data/ledger-adoption";
import * as ProfileRegistry from "@/data/profile-registry";
import { acceptCurrency, setCurrency } from "@/data/settings-core";
import { settleStartingCategories } from "@/data/starting-categories";
import { outboxPendingCount, resetSyncForAccountSwitch } from "@/data/sync-outbox-core";
import * as SyncStore from "@/data/sync-store";
import type { Database } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";
import { syncTransport } from "@/lib/cloud-sync";
import { setCloudSession } from "@/lib/convex";
import * as JoinedProfiles from "@/lib/joined-profiles";

import { internal } from "../../../../packages/backend/convex/_generated/api";
import { reconcileAdoption } from "./lifecycle-commands";

const run = Effect.runPromise;
const AT = new Date("2026-12-20T10:00:00.000Z");
const STARTING = 14;
const GROCERIES = seededCategoryId("Groceries", false);
const FUEL = seededCategoryId("Fuel", false);
const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";

async function newPhone() {
    const db = migratedDatabase();
    await run(bootstrapLocalData(db));
    return db;
}

const signIn = (db: Database) => {
    vi.spyOn(ProfileRegistry, "profileRegistry").mockReturnValue(db);
    return run(reconcileAdoption({ accountId: mockAccount.subject, db }));
};

/** The sign-in builds before this fix ran on an untouched phone: sync on, nothing queued. */
const signInBeforeFix = (db: Database) =>
    run(completeAdoption(db, null, { pushLocal: false, wipeAccount: false, wipeLocal: false }, mockAccount.subject));

const sync = (db: Database, pull = syncTransport().pull) =>
    run(
        SyncStore.make.pipe(
            Effect.flatMap((store) => store.sync(db)),
            Effect.provideService(SyncStore.SyncTransport, { ...syncTransport(), pull }),
            Effect.provideService(SyncStore.InboxTransport, {
                ack: asCloudCall(async () => null),
                inbox: asCloudCall(async () => []),
            })
        )
    );

const pushAs = (rows: readonly unknown[]) =>
    authenticatedAs(mockServer, mockAccount).mutation(makeFunctionReference<"mutation">("sync:pushV2"), {
        deviceId: "web",
        rows,
    });

async function accountCategories() {
    const page = await authenticatedAs(mockServer, mockAccount).query(
        makeFunctionReference<
            "query",
            { cursor: number; limit: number },
            { rows: { table: string; updatedAt: number }[] }
        >("sync:pullSinceV2"),
        { cursor: 0, limit: 200 }
    );
    return page.rows.filter((row) => row.table === "categories");
}

/** Runs the repair with `meanwhile` happening just after its first read of the account, or its last. */
const settleDuring = (db: Database, read: "first" | "last", meanwhile: () => Promise<unknown>) => {
    const { pull } = syncTransport();
    let waiting = true;
    return run(
        settleStartingCategories(
            db,
            (args) =>
                pull(args).pipe(
                    Effect.tap(() => {
                        const act = waiting && (read === "first" || args.limit === 1);
                        waiting &&= !act;
                        return act ? Effect.promise(meanwhile) : Effect.void;
                    })
                ),
            "en"
        )
    );
};

const setting = (localId: string, value: string) => ({
    deletedAt: null,
    fields: { value },
    localId,
    table: "appMeta",
    updatedAt: AT.getTime(),
});

const log = (db: Database, categoryId = GROCERIES) =>
    db.insert(transactions).values({
        amount: 20,
        categoryId,
        date: AT,
        day: AT,
        id: `entry-${categoryId}`,
        income: false,
        month: AT,
        note: "Market",
        updatedAt: AT,
    });

const liveCategories = (db: Database) => db.select().from(categories).where(isNull(categories.deletedAt));

async function entryNames(db: Database) {
    const names = new Map((await liveCategories(db)).map((row) => [row.id, row.name]));
    const entries = await db.select().from(transactions).where(isNull(transactions.deletedAt));
    return entries.map((row) => names.get(row.categoryId ?? "") ?? "Uncategorized");
}

async function categoryOn(db: Database, id: string) {
    const [row] = await db.select().from(categories).where(eq(categories.id, id));
    return row;
}

/** Two passes: a repair queues its rows after the first one. */
async function settle(...phones: Database[]) {
    for (let round = 0; round < 2; round += 1) {
        for (const db of phones) {
            await sync(db);
        }
    }
}

beforeEach(async () => {
    mockServer = syncHarness();
    mockAccount = await seedProUser(mockServer);
    setCloudSession("account", mockAccount.subject);
    mockProfile = undefined;
});

describe("signing in on a phone nobody has used", () => {
    it("gives the next phone, and Ori, the starting categories its entries use", async () => {
        const first = await newPhone();
        await signIn(first);
        await sync(first);
        await expect(accountCategories()).resolves.toHaveLength(STARTING);
        await log(first);
        await sync(first);

        const second = await newPhone();
        await signIn(second);
        await sync(second);

        await expect(liveCategories(second)).resolves.toHaveLength(STARTING);
        await expect(entryNames(second)).resolves.toStrictEqual(["Groceries"]);
        const user = { connectionId: "test", scopes: ["ledger:read"], userId: mockAccount.userId };
        await expect(mockServer.query(internal.mcpLedger.recentTransactions, { user })).resolves.toMatchObject([
            { category: "Groceries" },
        ]);
    });

    it("carries the currency picked before signing in", async () => {
        const first = await newPhone();
        await run(Meta.set(first, "currency", "EUR"));
        await signIn(first);
        await sync(first);

        const second = await newPhone();
        await signIn(second);
        await sync(second);

        expect(Meta.getSync(second, "currency")).toBe("EUR");
    });

    it("keeps two phones' categories when the second signs in before the first has pushed", async () => {
        const [first, second] = [await newPhone(), await newPhone()];
        await signIn(first);
        await signIn(second);

        await settle(first, second);

        await expect(liveCategories(first)).resolves.toHaveLength(STARTING);
        await expect(liveCategories(second)).resolves.toHaveLength(STARTING);
    });

    it("keeps them, and asks nothing, when the web has only saved its time zone", async () => {
        await pushAs([setting("homeTimeZone", "America/Caracas")]);
        const [untouched, used] = [await newPhone(), await newPhone()];
        await log(used);

        await expect(signIn(used)).resolves.toBe("settled");
        await sync(used);
        await signIn(untouched);
        await sync(untouched);

        await expect(liveCategories(untouched)).resolves.toHaveLength(STARTING);
        await expect(entryNames(untouched)).resolves.toStrictEqual(["Groceries"]);
    });

    it("loses to a rename still offline elsewhere, and to the currency the account already has", async () => {
        const older = await newPhone();
        await signInBeforeFix(older);
        await run(Meta.set(older, "startingCategoriesSettled", true));
        await sync(older);
        await older.update(categories).set({ name: "Market", updatedAt: AT }).where(eq(categories.id, GROCERIES));
        await pushAs([setting("currency", "EUR")]);

        const next = await newPhone();
        await signIn(next);
        // "I already have an account" settles the currency as sign-in ends, before the first sync.
        await run(acceptCurrency(next));
        await sync(next);
        await settle(older, next);

        for (const phone of [older, next]) {
            await expect(categoryOn(phone, GROCERIES)).resolves.toMatchObject({ name: "Market" });
            expect(Meta.getSync(phone, "currency")).toBe("EUR");
        }
    });

    it("keeps a chosen currency over another phone's default when both start the account", async () => {
        const [chose, guessed] = [await newPhone(), await newPhone()];
        await run(setCurrency(chose, "EUR"));
        // The higher device id wins a tie.
        await run(Meta.set(chose, "syncDeviceId", "a"));
        await run(Meta.set(guessed, "syncDeviceId", "z"));
        await signIn(chose);
        await signIn(guessed);
        await run(acceptCurrency(guessed));

        await settle(guessed, chose);
        await settle(guessed);

        expect(Meta.getSync(chose, "currency")).toBe("EUR");
        expect(Meta.getSync(guessed, "currency")).toBe("EUR");
    });
});

describe("an account that never got its starting categories", () => {
    let first: Database;

    beforeEach(async () => {
        first = await newPhone();
        await signInBeforeFix(first);
        await run(Meta.set(first, "startingCategoriesSettled", true));
        await sync(first);
        await log(first);
        await sync(first);
        await run(Meta.remove(first, ["startingCategoriesSettled"]));
    });

    async function emptySecondPhone() {
        const second = await newPhone();
        await signIn(second);
        await expect(entryNames(second)).resolves.toStrictEqual(["Uncategorized"]);
        return second;
    }

    it("takes them from the phone that has them, as the person left them", async () => {
        const second = await emptySecondPhone();
        await run(Meta.set(second, "startingCategoriesSettled", true));
        const edited = { color: "#101010", customName: true, name: "Market", sortOrder: 9, updatedAt: new Date() };
        await first.update(categories).set(edited).where(eq(categories.id, GROCERIES));
        await first.update(categories).set({ deletedAt: new Date() }).where(eq(categories.id, FUEL));

        await settle(first, second);

        await expect(liveCategories(second)).resolves.toHaveLength(STARTING - 1);
        await expect(entryNames(second)).resolves.toStrictEqual(["Market"]);
        await expect(categoryOn(second, GROCERIES)).resolves.toMatchObject(edited);
    });

    it("puts them back from a phone without any, and yields to an edit still offline on the first", async () => {
        const second = await emptySecondPhone();
        const edited = { name: "Market", sortOrder: 9, updatedAt: AT };
        await first.update(categories).set(edited).where(eq(categories.id, GROCERIES));
        await first.update(categories).set({ deletedAt: AT, updatedAt: AT }).where(eq(categories.id, FUEL));

        await settle(second);
        await expect(entryNames(second)).resolves.toStrictEqual(["Groceries"]);
        await expect(liveCategories(second)).resolves.toHaveLength(STARTING);

        await settle(first, second);
        await expect(entryNames(second)).resolves.toStrictEqual(["Market"]);
        await expect(liveCategories(second)).resolves.toHaveLength(STARTING - 1);
        await expect(liveCategories(first)).resolves.toHaveLength(STARTING - 1);
    });

    it("sends one nobody edited as older than an edit still offline elsewhere", async () => {
        await settle(first);
        const sent = (await accountCategories()).map((row) => row.updatedAt);
        expect(sent).toStrictEqual(Array.from({ length: STARTING }, () => 0));
        await expect(liveCategories(first)).resolves.toHaveLength(STARTING);
    });

    it("puts back the rest when the account only got the one the person edited", async () => {
        await first.delete(transactions);
        await first
            .update(categories)
            .set({ name: "Market", updatedAt: new Date() })
            .where(eq(categories.id, GROCERIES));
        await run(Meta.set(first, "startingCategoriesSettled", true));
        await sync(first);
        const second = await newPhone();
        await signIn(second);

        await settle(second);

        await expect(liveCategories(second)).resolves.toHaveLength(STARTING);
        await expect(categoryOn(second, GROCERIES)).resolves.toMatchObject({ name: "Market" });
    });

    it("ends the same when both phones repair at once, and never runs again", async () => {
        const second = await emptySecondPhone();

        await Promise.all([sync(first), sync(second)]);
        await Promise.all([sync(first), sync(second)]);
        await settle(first, second);

        const stripped = (await liveCategories(first)).map(({ id, name, sortOrder }) => ({ id, name, sortOrder }));
        expect(stripped).toHaveLength(STARTING);
        await expect(liveCategories(second)).resolves.toMatchObject(stripped);
        await expect(run(outboxPendingCount(second))).resolves.toBe(0);
        expect(Meta.getSync(second, "startingCategoriesSettled")).toBe(true);
    });

    it("leaves out one the person made again, unless something still uses the old one", async () => {
        const second = await emptySecondPhone();
        const made = { deletedAt: null, income: false, parentId: null, updatedAt: AT };
        await second.insert(categories).values([
            { ...made, id: "my-groceries", name: "groceries" },
            { ...made, id: "my-fuel", name: "Fuel" },
            { ...made, id: "my-rent", name: "Rent" },
            // Added from the Transport suggestion, then renamed: it no longer stands in for it.
            { ...made, customName: true, id: "my-trips", name: "Road Trips", preset: "Transport" },
        ]);
        const rent = seededCategoryId("Rent", false);
        await pushAs([setting("rules", JSON.stringify([{ categoryId: rent, type: "category" }]))]);

        await sync(second);
        await settle(second);

        await expect(entryNames(second)).resolves.toStrictEqual(["Groceries"]);
        await expect(categoryOn(second, rent)).resolves.toBeDefined();
        await expect(categoryOn(second, FUEL)).resolves.toBeUndefined();
        await expect(liveCategories(second)).resolves.toHaveLength(STARTING - 1 + 4);
    });

    it("sends one it left out when the person picks it later", async () => {
        const second = await emptySecondPhone();
        await pushAs([
            {
                deletedAt: null,
                fields: {
                    color: null,
                    dateCreated: 1,
                    emoji: null,
                    icon: null,
                    income: false,
                    name: "Fuel",
                    parentId: null,
                    sortOrder: 20,
                },
                localId: "their-fuel",
                table: "categories",
                updatedAt: AT.getTime(),
            },
        ]);
        await settle(first, second);
        await expect(categoryOn(second, FUEL)).resolves.toBeUndefined();

        await log(first, FUEL);
        await settle(first, second);

        await expect(entryNames(second)).resolves.toStrictEqual(["Groceries", "Fuel"]);
    });

    it("waits when an entry reaches the account while it is deciding", async () => {
        const second = await emptySecondPhone();
        await second
            .insert(categories)
            .values({ id: "my-fuel", income: false, name: "Fuel", parentId: null, updatedAt: AT });
        await run(Meta.set(second, "startingCategoriesSettled", true));
        await sync(second);
        await run(Meta.remove(second, ["startingCategoriesSettled"]));

        await settleDuring(second, "first", async () => {
            await log(first, FUEL);
            await run(Meta.set(first, "startingCategoriesSettled", true));
            await sync(first);
        });
        await settle(second);

        await expect(entryNames(second)).resolves.toStrictEqual(["Groceries", "Fuel"]);
        await expect(categoryOn(second, FUEL)).resolves.toBeDefined();
    });

    it("leaves the next account's repair due when the person switches while it is deciding", async () => {
        const second = await emptySecondPhone();

        await settleDuring(second, "last", () => run(resetSyncForAccountSwitch(second)));

        expect(Meta.getSync(second, "startingCategoriesSettled")).not.toBe(true);
        await expect(liveCategories(second)).resolves.toHaveLength(0);
    });

    it("stays due when the session changes hands during the pass that would repair it", async () => {
        const second = await emptySecondPhone();
        const { pull } = syncTransport();

        await sync(second, (args) =>
            pull(args).pipe(
                Effect.tap(() =>
                    Effect.sync(() => {
                        // Only the repair's last read asks for a single row.
                        if (args.limit === 1) {
                            setCloudSession("account", "someone-else");
                        }
                    })
                )
            )
        );

        expect(Meta.getSync(second, "startingCategoriesSettled")).not.toBe(true);
        await expect(liveCategories(second)).resolves.toHaveLength(0);
    });

    it("brings no money back after everything was erased", async () => {
        await run(eraseLedger(first, "everything"));
        const second = await newPhone();

        await sync(first);
        await signIn(second);
        await settle(first, second);

        for (const phone of [first, second]) {
            await expect(liveCategories(phone)).resolves.toHaveLength(STARTING);
            await expect(entryNames(phone)).resolves.toStrictEqual([]);
        }
    });
});

test("adds nothing to an account set up from another app's export", async () => {
    const imported = { color: null, dateCreated: 1, emoji: null, icon: null, income: false, parentId: null };
    await pushAs([
        {
            deletedAt: null,
            fields: { ...imported, name: "Pets", sortOrder: 0 },
            localId: "pets",
            table: "categories",
            updatedAt: AT.getTime(),
        },
    ]);
    const phone = await newPhone();
    await signIn(phone);

    await settle(phone);

    await expect(liveCategories(phone)).resolves.toMatchObject([{ name: "Pets" }]);
});

test("leaves a joined profile's categories to its owner's phone", async () => {
    vi.spyOn(JoinedProfiles, "activeLedgerIsJoined").mockReturnValue(true);
    mockProfile = HOME;
    vi.spyOn(ProfileRegistry, "profileRegistry").mockReturnValue(migratedDatabase());
    const member = migratedDatabase();
    await run(bootstrapLocalData(member, { replicaFor: mockAccount.subject }));
    await signInBeforeFix(member);

    await settle(member);

    await expect(liveCategories(member)).resolves.toHaveLength(0);
    vi.restoreAllMocks();
});
