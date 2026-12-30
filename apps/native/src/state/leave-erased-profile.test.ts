import type { DefaultFunctionArgs, FunctionReference } from "convex/server";
import { getFunctionName, makeFunctionReference } from "convex/server";
import { eq, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { asCloudCall } from "@/lib/fake-cloud";

import { authenticatedAs, seedProUser, syncHarness } from "../../../../packages/backend/confect/test.helpers";
import type { SeededIdentity } from "../../../../packages/backend/confect/test.helpers";

const WORK = "5d2e7a14-93b8-4f61-8c0d-1e6b3f9a2c47";
const START = Date.UTC(2026, 11, 28, 12);
const MINUTE = 60_000;

/** The profile the app was launched into, and the one it opens next. */
let mockOpen: string | undefined;
let mockNext: string | undefined;
let mockServer: ReturnType<typeof syncHarness>;
let mockAccount: SeededIdentity;
let mockLedger: Database | null = null;
/** Files the person's last capture while the ledger settles. */
let mockDrain: () => Promise<void> = () => Promise.resolve();

const mockNameOf = (reference: FunctionReference<"mutation" | "query"> | string) =>
    typeof reference === "string" ? reference : getFunctionName(reference);

vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => mockOpen,
    recordProfileSwitch: () => undefined,
    writeActiveProfile: (id: string | undefined) => {
        mockNext = id;
    },
}));
vi.mock("@/data/profile-ledger-files", () => ({
    deleteProfileLedger: () =>
        Effect.sync(() => {
            mockLedger = null;
        }),
    openProfileLedger: () => Effect.sync(() => mockLedger),
    profileLedgerDeletionPending: () => mockLedger !== null,
    profileLedgerExists: () => mockLedger !== null,
    profileLedgerFileExists: () => mockLedger !== null,
    profileLedgerIds: () => (mockLedger === null ? [] : [WORK]),
}));
vi.mock("@/lib/widget-bridge", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/widget-bridge")>()),
    hasPendingQueueWork: () => false,
    retireLedger: () => undefined,
}));
vi.mock("@/data/pending-writes", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/pending-writes")>()),
    drainDevicePendingWritesOrFail: () => Effect.promise(() => mockDrain()),
}));
vi.mock("@/data/use-deferred-delete", () => ({ flushDeferredDeletes: Effect.void }));
vi.mock("expo-updates", () => ({ reloadAsync: vi.fn(() => Promise.resolve()) }));
vi.mock("expo-notifications", () => ({}));
vi.mock("@/lib/photo-storage", () => ({ photoFiles: {} }));
vi.mock("@/lib/spotlight", () => ({ emptySpotlight: () => Effect.void }));
vi.mock("@/lib/data-transfer", () => ({ clearSharedFiles: () => undefined }));
vi.mock("@/data/calculator-profiles", () => ({ clearCalculatorProfiles: Effect.void }));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudMutation: (reference: FunctionReference<"mutation"> | string, args: DefaultFunctionArgs = {}) =>
        asCloudCall(() =>
            authenticatedAs(mockServer, mockAccount).mutation(
                makeFunctionReference<"mutation">(mockNameOf(reference)),
                args
            )
        )(),
    cloudQuery: (reference: FunctionReference<"query"> | string, args: DefaultFunctionArgs = {}) =>
        asCloudCall(() =>
            authenticatedAs(mockServer, mockAccount).query(makeFunctionReference<"query">(mockNameOf(reference)), args)
        )(),
    reachableUserId: () => mockAccount.userId,
}));

import { Meta } from "@/data/app-meta-core";
import { seedCategories } from "@/data/categories-core";
import { recordOutcomes } from "@/data/ori-outcomes-core";
import { reopenDrains } from "@/data/pending-writes";
import {
    closeProfileRegistry,
    deletedProfilesOwed,
    openProfileRegistry,
    retireProfiles,
} from "@/data/profile-registry";
import { settleStartingCategories } from "@/data/starting-categories";
import { runSync } from "@/data/sync-engine-core";
import { setSyncEnabled } from "@/data/sync-outbox-core";
import type { Database } from "@/db/client";
import { categories, oriOutcomes, profiles, transactions } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { syncTransport } from "@/lib/cloud-sync";
import { setCloudSession } from "@/lib/convex";
import { finishErase } from "@/lib/erase-residue";

import { api } from "../../../../packages/backend/convex/_generated/api";
import { leaveErasedProfile } from "./leave-erased-profile";
import { reconcileAdoption } from "./lifecycle-commands";

const run = Effect.runPromise;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

async function log(db: Database, note: string) {
    const at = new Date();
    await db.insert(transactions).values({
        amount: 20,
        date: at,
        day: at,
        id: crypto.randomUUID(),
        imageUri: `file:///photos/${note}.jpg`,
        income: false,
        month: at,
        note,
        updatedAt: at,
    });
}

const notesOn = async (db: Database) =>
    (await db.select().from(transactions).where(isNull(transactions.deletedAt))).map((row) => row.note);
const namesOn = async (db: Database) =>
    (await db.select().from(profiles).where(isNull(profiles.deletedAt))).map((row) => row.name);

const categoriesOn = async (db: Database) =>
    (await db.select().from(categories).where(isNull(categories.deletedAt))).map((row) => row.name).sort();

describe("a profile erased from another device", () => {
    let personal: Database;
    let work: Database;
    let starters: (string | null)[];

    const syncOpen = async (db: Database, profileId: string | undefined) => {
        mockOpen = profileId;
        await run(runSync(db, syncTransport()));
        await run(runSync(db, syncTransport()));
    };
    /** As the pass of Personal does with what it pulled. */
    const syncPersonal = async () => {
        await syncOpen(personal, undefined);
        await run(retireProfiles(await run(deletedProfilesOwed(personal))));
    };
    const eraseElsewhere = async () => {
        const as = authenticatedAs(mockServer, mockAccount);
        const { userId } = mockAccount;
        const before = await as.mutation(api.dataErasure.erase, { before: Date.now(), userId });
        await vi.waitUntil(async () => (await as.query(api.dataErasure.emptied, { before, userId })) !== null, 4000);
    };

    beforeEach(async () => {
        vi.useFakeTimers({ now: START, toFake: ["Date"] });
        vi.stubGlobal("__DEV__", false);
        mockServer = syncHarness();
        mockAccount = await seedProUser(mockServer);
        mockDrain = () => Promise.resolve();
        personal = transactionalDatabase();
        work = transactionalDatabase();
        mockLedger = work;
        for (const db of [personal, work]) {
            await run(setSyncEnabled(db, true));
            await run(Meta.set(db, "ledgerAdoption", mockAccount.userId));
        }
        const at = new Date();
        await personal.insert(profiles).values({ dateCreated: at, id: WORK, name: "Work", updatedAt: at });
        await log(work, "old");
        await run(seedCategories(work, "en"));
        starters = await categoriesOn(work);
        mockOpen = undefined;
        await run(closeProfileRegistry());
        await run(openProfileRegistry(personal));
        await syncOpen(personal, undefined);
        await syncOpen(work, WORK);
        mockNext = WORK;
        reopenDrains();
        pass(MINUTE);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("is left while it is open, and goes with its photos", async () => {
        await run(leaveErasedProfile(work));
        expect(mockNext).toBe(WORK);
        // Not on the server yet, so its photo is only here.
        await log(work, "unsent");
        pass(MINUTE);
        await eraseElsewhere();
        pass(MINUTE);
        await syncOpen(work, WORK);
        await run(leaveErasedProfile(work));
        expect(mockNext).toBeUndefined();

        await syncPersonal();
        expect(mockLedger).toBeNull();
        await expect(namesOn(personal)).resolves.toStrictEqual([]);
        const owed = await run(Meta.get(personal, "erasedPhotos"));
        expect([...owed].sort()).toStrictEqual(["old.jpg", "unsent.jpg"]);
    });

    it.each(["before it heard", "while it was leaving"])(
        "stays, as a new one, with what was written %s",
        async (when) => {
            await eraseElsewhere();
            pass(MINUTE);
            if (when === "before it heard") {
                await log(work, "new");
            } else {
                mockDrain = () => log(work, "new");
            }
            await syncOpen(work, WORK);
            await run(leaveErasedProfile(work));
            await run(leaveErasedProfile(work));
            expect(mockNext).toBe(WORK);
            await syncOpen(work, WORK);
            await expect(notesOn(work)).resolves.toStrictEqual(["new"]);
            await expect(categoriesOn(work)).resolves.toStrictEqual(starters);

            await syncPersonal();
            await syncPersonal();
            expect(mockLedger).not.toBeNull();
            await expect(namesOn(personal)).resolves.toStrictEqual(["Profile"]);
        }
    );

    it("is given back when it was not open and holds something from after it", async () => {
        await eraseElsewhere();
        pass(MINUTE);
        await log(work, "new");
        await syncPersonal();
        expect(mockLedger).not.toBeNull();
        await expect(namesOn(personal)).resolves.toStrictEqual(["Profile"]);
        await syncPersonal();
        // The repair of accounts that never got them runs after any sync, and must leave these to the erase.
        const repair = () => run(settleStartingCategories(work, syncTransport().pull, "en"));
        await syncOpen(work, WORK);
        await repair();
        await expect(categoriesOn(work)).resolves.toStrictEqual([]);
        await run(leaveErasedProfile(work));
        expect(mockNext).toBe(WORK);
        await syncOpen(work, WORK);
        await run(Meta.remove(work, ["startingCategoriesSettled"]));
        await repair();
        await expect(notesOn(work)).resolves.toStrictEqual(["new"]);
        await expect(categoriesOn(work)).resolves.toStrictEqual(starters);
        // One the person deletes after that is theirs to delete.
        const at = new Date();
        await work.update(categories).set({ deletedAt: at, updatedAt: at }).where(eq(categories.name, "Fuel"));
        await run(leaveErasedProfile(work));
        await expect(categoriesOn(work)).resolves.toStrictEqual(starters.filter((name) => name !== "Fuel"));
    });

    it.each(["is left", "stays as a new one"])("%s when it was made offline before the erase", async (outcome) => {
        const id = "9e3f2c74-6a8b-4da5-9c49-5a7f0b3d8e2c";
        const trip = transactionalDatabase();
        await run(setSyncEnabled(trip, true));
        await run(Meta.set(trip, "ledgerAdoption", mockAccount.userId));
        const at = new Date();
        await personal.insert(profiles).values({ dateCreated: at, id, name: "Trip", updatedAt: at });
        await log(trip, "old");
        const answer = {
            categoryName: "Fun",
            domain: null,
            emoji: null,
            isNewCategory: false,
            parentCategoryName: null,
            tags: [],
        };
        await run(Meta.set(trip, "merchantBook", { cafe: { answer, expiresAt: Date.now() + 60 * MINUTE } }));
        mockNext = id;
        mockLedger = trip;
        pass(MINUTE);
        await eraseElsewhere();
        pass(MINUTE);
        if (outcome !== "is left") {
            await log(trip, "new");
        }
        await syncOpen(trip, id);
        await run(leaveErasedProfile(trip));
        await syncOpen(trip, id);
        const [row] = await personal.select().from(profiles).where(eq(profiles.id, id));
        if (outcome === "is left") {
            expect(mockNext).toBeUndefined();
        } else {
            expect(mockNext).toBe(id);
            expect(row?.name).toBe("Profile");
            await expect(notesOn(trip)).resolves.toStrictEqual(["new"]);
            await expect(run(Meta.get(trip, "merchantBook"))).resolves.toStrictEqual(
                await run(Meta.get(transactionalDatabase(), "merchantBook"))
            );
        }
    });

    it.each([
        { outcome: "is left", personal: "confirmed before it" },
        { outcome: "stays", personal: "confirmed before it" },
        { outcome: "is left", personal: "confirmed after it" },
        { outcome: "stays", personal: "confirmed after it" },
    ])(
        "$outcome with nothing old on the server, when it first got there late and Personal was $personal",
        async ({ outcome, personal: confirmed }) => {
            const id = "9e3f2c74-6a8b-4da5-9c49-5a7f0b3d8e2c";
            const trip = transactionalDatabase();
            await run(seedCategories(trip, "en"));
            await run(Meta.set(trip, "profileMadeHere", true));
            const at = new Date();
            await personal.insert(profiles).values({ dateCreated: at, id, name: "Trip", updatedAt: at });
            await log(trip, "old");
            mockNext = id;
            mockLedger = trip;
            pass(MINUTE);
            if (confirmed === "confirmed after it") {
                await run(Meta.set(trip, "syncAccountSubject", mockAccount.userId));
                await run(Meta.set(personal, "broughtAt", Date.now()));
                pass(MINUTE);
            }
            await eraseElsewhere();
            pass(MINUTE);
            if (outcome === "stays") {
                await log(trip, "new");
            }
            mockOpen = id;
            setCloudSession("account", mockAccount.userId);
            const adopted = await run(reconcileAdoption({ accountId: mockAccount.userId, db: trip }));
            expect(adopted).toBe("settled");
            await syncOpen(trip, id);
            await run(leaveErasedProfile(trip));
            await syncOpen(trip, id);
            await syncPersonal();

            expect(mockNext).toBe(outcome === "stays" ? id : undefined);
            const later = transactionalDatabase();
            await run(setSyncEnabled(later, true));
            await syncOpen(later, id);
            await expect(notesOn(later)).resolves.toStrictEqual(outcome === "stays" ? ["new"] : []);
        }
    );

    it("is not left when it was made after the erase, before the server has its row", async () => {
        await eraseElsewhere();
        pass(MINUTE);
        const id = "9e3f2c74-6a8b-4da5-9c49-5a7f0b3d8e2c";
        const trip = transactionalDatabase();
        await run(setSyncEnabled(trip, true));
        await run(Meta.set(trip, "ledgerAdoption", mockAccount.userId));
        const at = new Date();
        await personal.insert(profiles).values({ dateCreated: at, id, name: "Trip", updatedAt: at });
        mockNext = id;
        await syncOpen(trip, id);
        await run(leaveErasedProfile(trip));
        expect(mockNext).toBe(id);
        await expect(namesOn(personal)).resolves.toContain("Trip");
    });

    it("leaves nothing of what Ori did in a ledger that is not open", async () => {
        const chat = { threadId: "thread", userId: mockAccount.userId };
        await run(recordOutcomes(work, chat, [{ changeId: "old", outcome: "saved", rowIds: ["row"] }]));
        pass(MINUTE);
        await eraseElsewhere();
        pass(MINUTE);
        await log(work, "new");
        await syncPersonal();
        await run(finishErase(personal));
        await expect(work.select().from(oriOutcomes)).resolves.toStrictEqual([]);
    });
});
