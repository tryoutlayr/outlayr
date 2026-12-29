import type { DefaultFunctionArgs, FunctionReference } from "convex/server";
import { makeFunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import type { Value } from "convex/values";
import { eq, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { migratedDatabase as mockMigratedDatabase } from "@/db/test-database";
import { asCloudCall } from "@/lib/fake-cloud";

import {
    authenticatedAs,
    seedAuthUser,
    seedProUser,
    syncHarness,
} from "../../../../packages/backend/confect/test.helpers";
import type { SeededIdentity } from "../../../../packages/backend/confect/test.helpers";

const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";
const LOOK = { customColor: null, emoji: "🏠", icon: null, imageColor: null, imageKey: null, name: "Home" };
const AT = new Date("2026-03-04T10:00:00.000Z");

let mockServer: ReturnType<typeof syncHarness>;
let mockAccount: SeededIdentity;
/** One phone's disk: its ledgers by file name, the profile it opens next, and the one this launch opened. */
let mockFiles: Map<string, Database>;
let mockNextProfile: string | undefined;
let mockOpenProfile: string | undefined;
const mockDurable = new Map<string, string>();

vi.mock("@/lib/active-profile", () => ({
    activeProfileId: () => mockOpenProfile,
    readProfileSwitch: () => [],
    recordProfileSwitch: () => undefined,
    retargetProfileSwitch: () => undefined,
    writeActiveProfile: (id: string | undefined) => {
        mockNextProfile = id;
    },
    writeProfileSwitch: () => undefined,
}));
vi.mock("expo-file-system", async (importOriginal) => ({
    ...(await importOriginal<typeof import("expo-file-system")>()),
    File: vi.fn(),
    Paths: {},
}));
vi.mock("@/lib/durable-file", () => ({
    clearDurably: () => mockDurable.clear(),
    readDurably: () => mockDurable.get("joined") ?? null,
    writeDurably: (_file: unknown, text: string) => mockDurable.set("joined", text),
}));
vi.mock("expo-updates", () => ({
    reloadAsync: () => {
        mockOpenProfile = mockNextProfile;
        return Promise.resolve();
    },
}));
vi.mock("drizzle-orm/expo-sqlite/migrator", () => ({ migrate: () => Promise.resolve() }));
vi.mock("@/db/client", () => ({
    closeDatabase: () => Effect.void,
    openDatabase: (name: string) => {
        const file = mockFiles.get(name) ?? mockMigratedDatabase();
        mockFiles.set(name, file);
        return file;
    },
}));
vi.mock("@/data/profile-ledger-files", async () => {
    const { databaseNameFor, parseProfileId } = await import("@/domain/profiles");
    const exists = (id: string) => mockFiles.has(databaseNameFor(id));
    return {
        clearProfileLedgerReady: () => undefined,
        deleteProfileLedger: (id: string) => Effect.sync(() => mockFiles.delete(databaseNameFor(id))),
        markProfileLedgerReady: () => undefined,
        openProfileLedger: (id: string) => Effect.sync(() => mockFiles.get(databaseNameFor(id))),
        profileLedgerDeletionPending: exists,
        profileLedgerExists: exists,
        profileLedgerFileExists: exists,
        profileLedgerIds: () =>
            [...mockFiles.keys()].flatMap((name) => parseProfileId(name.replaceAll(/^outlayr-|\.db$/g, "")) ?? []),
    };
});
vi.mock("@/data/pending-writes", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/pending-writes")>()),
    drainDevicePendingWritesOrFail: () => Effect.void,
}));
vi.mock("@/data/use-deferred-delete", () => ({ flushDeferredDeletes: Effect.void }));
vi.mock("@/lib/widget-bridge", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/widget-bridge")>()),
    retireLedger: () => undefined,
}));
vi.mock("@/lib/photo-storage", () => ({ photoFiles: {} }));
vi.mock("expo-localization", () => ({
    getCalendars: () => [],
    getLocales: () => [{ currencyCode: "USD", languageCode: "en" }],
}));
vi.mock("expo-notifications", () => ({}));
// The client rebuilds a server refusal with the app's own ConvexError, and the backend here loads another copy of it.
const mockOnServer = <A>(run: () => Promise<A>) =>
    asCloudCall(() =>
        run().catch((error: unknown) => {
            throw error instanceof Error && "data" in error ? new ConvexError(error.data as Value) : error;
        })
    )();
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudMutation: (path: FunctionReference<"mutation"> | string, args: DefaultFunctionArgs) =>
        mockOnServer(() =>
            authenticatedAs(mockServer, mockArrivesAs ?? mockAccount).mutation(
                typeof path === "string" ? makeFunctionReference<"mutation">(path) : path,
                args
            )
        ),
    cloudQuery: (query: FunctionReference<"query">, args: DefaultFunctionArgs) =>
        mockOnServer(() => authenticatedAs(mockServer, mockAccount).query(query, args)),
    currentCloudAccount: () => mockAccount.subject,
}));

let mockArrivesAs: SeededIdentity | null = null;
let mockDeletion: string | null = null;
vi.mock("@/lib/deletion-resume", async (importOriginal) => {
    const { noteDeletedAccount } = await import("@/data/ledger-adoption");
    return {
        ...(await importOriginal<typeof import("@/lib/deletion-resume")>()),
        resumePersistedCloudDeletion: () =>
            Effect.suspend(() => (mockDeletion === null ? Effect.void : noteDeletedAccount(mockDeletion))),
    };
});

import { createAdoptionSlot } from "@/data/adoption-retry";
import { Meta } from "@/data/app-meta-core";
import { seedCategories } from "@/data/categories-core";
import { queueDroppedChanges } from "@/data/dropped-changes";
import { eraseLedger } from "@/data/erase-core";
import { clearResidue, noteErasedPhotos } from "@/data/erased-traces";
import { openKept } from "@/data/kept-ledgers";
import { adoptedAccount, markAdopted } from "@/data/ledger-adoption";
import { reopenDrains } from "@/data/pending-writes";
import { deviceHasProfiles, openProfileRegistry } from "@/data/profile-registry";
import { runSync } from "@/data/sync-engine-core";
import { enableSyncForAccount, resumeSync, setSyncEnabled } from "@/data/sync-outbox-core";
import { tombstoneProfiles, wipePersonal } from "@/data/whole-erase";
import type { Database } from "@/db/client";
import { accounts, categories, mainBudget, outbox, profiles, tags, transactions } from "@/db/schema";
import { transaction } from "@/db/transaction";
import type { AdoptionChoice, AdoptionQuestion } from "@/domain/ledger-adoption";
import { databaseNameFor } from "@/domain/profiles";
import { syncTransport } from "@/lib/cloud-sync";
import { setCloudSession } from "@/lib/convex";
import { resetJoinedProfiles } from "@/lib/joined-profiles";
import { appRuntime } from "@/lib/runtime";
import { SecureStorage } from "@/lib/secure-storage";

import { api } from "../../../../packages/backend/convex/_generated/api";
import { reconcileLedgerCommand } from "./adoption-commands";
import { deleteAccountCommand, signOutCommand } from "./cloud-commands";
import { moveEntryToProfile, MoveEntryError } from "./entry-move";
import { joinProfileCommand, reconcileJoinedProfiles } from "./joined-profiles-commands";
import { completeAdoptionCommand, reconcileAdoption } from "./lifecycle-commands";
import { createProfileCommand, switchProfileCommand } from "./profiles-commands";

const run = Effect.runPromise;

const entry = (note: string) => ({
    amount: 900,
    date: AT,
    day: AT,
    id: note,
    income: false,
    month: AT,
    note,
    updatedAt: AT,
});

const openLedger = () => {
    const ledger = mockFiles.get(databaseNameFor(mockOpenProfile));
    if (ledger === undefined) {
        throw new Error("the open profile has no file");
    }
    return ledger;
};

const personalLedger = () => mockFiles.get(databaseNameFor(undefined)) ?? mockMigratedDatabase();

const homeLedger = () => mockFiles.get(databaseNameFor(HOME)) ?? mockMigratedDatabase();

const sync = () => run(runSync(openLedger(), syncTransport()));

async function notesIn(ledger: Database) {
    const rows = await ledger.select().from(transactions).where(isNull(transactions.deletedAt));
    return rows.map((row) => row.note).toSorted();
}

/** Another phone of this account, inside the shared profile's id. */
async function syncElsewhere(account: SeededIdentity, ledger: Database) {
    const here = { account: mockAccount, profile: mockOpenProfile };
    mockAccount = account;
    mockOpenProfile = HOME;
    await run(setSyncEnabled(ledger, true));
    await run(runSync(ledger, syncTransport()));
    mockAccount = here.account;
    mockOpenProfile = here.profile;
}

async function serverNotes(account: SeededIdentity) {
    const ledger = mockMigratedDatabase();
    await syncElsewhere(account, ledger);
    return notesIn(ledger);
}

const invite = async (owner: SeededIdentity) => {
    const { code } = await authenticatedAs(mockServer, owner).mutation(api.profileSharing.createInvite, {
        look: LOOK,
        profileId: HOME,
    });
    return code;
};

async function dispatch<Input>(
    command: {
        run: (registry: AtomRegistry.AtomRegistry, input: Input) => Promise<AsyncResult.AsyncResult<unknown, unknown>>;
    },
    input: Input
) {
    const storage = Layer.succeed(SecureStorage, {
        get: () => Effect.succeed(null),
        remove: () => Effect.void,
        set: () => Effect.void,
    });
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, storage]] });
    const result = await command.run(registry, input);
    registry.dispose();
    reopenDrains();
    return AsyncResult.isSuccess(result);
}

const signIn = async (account: SeededIdentity) => {
    mockAccount = account;
    setCloudSession("account", account.subject);
    const outcome = await run(reconcileAdoption({ accountId: account.subject, db: openLedger() }));
    reopenDrains();
    return outcome;
};

const signOut = () => {
    const client: object = { signOut: () => Promise.resolve() };
    return dispatch(signOutCommand, {
        accountId: mockAccount.subject,
        allowLocal: () => undefined,
        // SAFETY: a sign-out only calls this one method of the client.
        client: client as Parameters<typeof signOutCommand.run>[1]["client"],
        db: openLedger(),
        navigateToLedger: () => undefined,
    });
};

const CASH = { currency: "USD", dateCreated: AT, id: "cash", initialBalanceDate: AT, name: "Cash", updatedAt: AT };

const moveCoffeeHome = () =>
    moveEntryToProfile({
        accountId: "cash",
        commit: {
            db: openLedger(),
            draft: {
                accountId: null,
                amount: 5,
                categoryId: null,
                currency: "USD",
                date: AT,
                details: null,
                income: false,
                merchant: "Coffee",
                schedule: null,
            },
            source: "form",
        },
        entryId: "coffee",
        profileId: HOME,
        signedInAs: mockAccount.subject,
    });

const openHome = (account: SeededIdentity) =>
    dispatch(switchProfileCommand, { accountId: account.subject, from: openLedger(), profileId: HOME });

const join = async (account: SeededIdentity, code: string) => {
    mockAccount = account;
    return dispatch(joinProfileCommand, { accountId: account.subject, code, from: openLedger() });
};

describe("a joined profile when someone signs in", () => {
    let owner: SeededIdentity;
    let ownerLedger: Database;
    let first: SeededIdentity;
    let second: SeededIdentity;

    const ownerAdds = async (note: string) => {
        await run(setSyncEnabled(ownerLedger, true));
        await ownerLedger.insert(transactions).values(entry(note));
        await syncElsewhere(owner, ownerLedger);
    };

    beforeEach(async () => {
        vi.stubEnv("PROFILE_SHARING", "true");
        vi.stubGlobal("__DEV__", false);
        mockFiles = new Map([[databaseNameFor(undefined), mockMigratedDatabase()]]);
        mockOpenProfile = undefined;
        mockNextProfile = undefined;
        await run(openProfileRegistry(openLedger()));
        resetJoinedProfiles();
        reopenDrains();
        mockServer = syncHarness();
        owner = await seedProUser(mockServer);
        first = await seedAuthUser(mockServer);
        // Pro, so nothing but the app keeps this account from filling a ledger of its own.
        second = await seedProUser(mockServer);

        ownerLedger = mockMigratedDatabase();
        await ownerAdds("Rent");
        await join(first, await invite(owner));
        await sync();
        // The phone has not seen Later, and Offline has not left it, when the first member's session ends.
        await ownerAdds("Later");
        await openLedger().insert(transactions).values(entry("Offline"));
    });

    const joinElsewhere = async (account: SeededIdentity) => {
        const code = await invite(owner);
        await authenticatedAs(mockServer, account).mutation(api.profileSharing.claim, { code });
        return code;
    };

    /** The first member's entries are whole on the phone, and reach the profile once they are back in it. */
    const expectFirstToCarryOn = async () => {
        await signIn(first);
        await run(reconcileJoinedProfiles());
        await expect(openHome(first)).resolves.toBe(true);
        await sync();
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Offline", "Rent"]);
        await expect(notesIn(openLedger())).resolves.toStrictEqual(["Later", "Offline", "Rent"]);
    };

    it("sends what the same person wrote offline", async () => {
        expect(mockOpenProfile).toBe(HOME);
        await expect(signIn(first)).resolves.toBe("settled");

        await sync();
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Offline", "Rent"]);
        await expect(notesIn(openLedger())).resolves.toStrictEqual(["Later", "Offline", "Rent"]);
    });

    it("sends what the same person changed, added and deleted before signing out", async () => {
        await sync();
        await openLedger().insert(transactions).values(entry("Dinner"));
        await openLedger()
            .update(transactions)
            .set({ amount: 778, updatedAt: new Date() })
            .where(eq(transactions.id, "Offline"));
        await openLedger()
            .update(transactions)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(eq(transactions.id, "Rent"));

        await expect(signOut()).resolves.toBe(true);
        expect(mockOpenProfile).toBeUndefined();
        await signIn(first);
        await expect(openHome(first)).resolves.toBe(true);
        await expect(openLedger().select().from(outbox)).resolves.toHaveLength(3);
        await sync();

        await expect(serverNotes(owner)).resolves.toStrictEqual(["Dinner", "Later", "Offline"]);
        const seen = mockMigratedDatabase();
        await syncElsewhere(owner, seen);
        await expect(
            seen.select({ amount: transactions.amount }).from(transactions).where(eq(transactions.id, "Offline"))
        ).resolves.toStrictEqual([{ amount: 778 }]);
    });

    it("keeps changes made with sync turned off, whoever signs in, until the same person turns it on", async () => {
        await sync();
        await run(setSyncEnabled(openLedger(), false));
        await openLedger().insert(transactions).values(entry("Dinner"));
        await signOut();
        await signIn(second);
        await run(reconcileJoinedProfiles());
        expect(mockFiles.has(databaseNameFor(HOME))).toBe(true);
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Offline", "Rent"]);

        await signIn(first);
        await run(reconcileJoinedProfiles());
        await expect(openHome(first)).resolves.toBe(true);
        await sync();
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Offline", "Rent"]);

        await run(setSyncEnabled(openLedger(), true));
        await sync();
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Dinner", "Later", "Offline", "Rent"]);
    });

    it("keeps a profile an earlier build may have dropped changes from while someone else is signed in", async () => {
        await sync();
        await run(Meta.remove(openLedger(), ["droppedChangesQueued"]));
        await signOut();
        await signIn(second);
        await run(reconcileJoinedProfiles());

        expect(mockFiles.has(databaseNameFor(HOME))).toBe(true);
    });

    it("drops the unsent changes of a member removed while signed out, and opens Personal without them", async () => {
        await signOut();
        await authenticatedAs(mockServer, owner).mutation(api.profileSharing.removeMember, {
            memberId: first.subject,
            profileId: HOME,
        });

        await expect(signIn(first)).resolves.toBe("settled");
        await run(reconcileJoinedProfiles());

        expect(mockFiles.has(databaseNameFor(HOME))).toBe(false);
        await expect(notesIn(openLedger())).resolves.toStrictEqual([]);
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Rent"]);
    });

    it("sends them after someone else signed in and erased everything on this phone", async () => {
        await signOut();
        await signIn(second);
        await run(reconcileJoinedProfiles());
        await run(tombstoneProfiles(openLedger(), Date.now(), []));
        await run(wipePersonal(openLedger(), "en", Effect.void));
        await run(openProfileRegistry(openLedger()));

        await expectFirstToCarryOn();
    });

    it("queues once what an earlier build dropped at sign-out, and nothing the server has as new or newer", async () => {
        const amounts = async (ledger: Database) =>
            Object.fromEntries(
                (await ledger.select().from(transactions).where(isNull(transactions.deletedAt))).map((row) => [
                    row.id,
                    row.amount,
                ])
            );
        const set = (ledger: Database, id: string, values: Partial<typeof transactions.$inferInsert>) =>
            ledger.update(transactions).set(values).where(eq(transactions.id, id));
        // The owner's clock runs ahead, so its copy here looks newer than anything done on this phone.
        const ahead = new Date(Date.now() + 86_400_000);
        await ownerLedger.insert(transactions).values({ ...entry("Ahead"), updatedAt: ahead });
        await ownerAdds("Edited by both");
        await ownerAdds("Deleted by the owner");
        await sync();
        const home = openLedger();
        await run(Meta.remove(home, ["droppedChangesQueued"]));
        await set(home, "Offline", { amount: 778, updatedAt: new Date() });
        await set(home, "Rent", { deletedAt: new Date(), updatedAt: new Date() });
        await set(home, "Edited by both", { amount: 1, updatedAt: new Date() });
        await set(home, "Deleted by the owner", { amount: 2, updatedAt: new Date() });
        await home.insert(transactions).values(entry("Dinner"));
        await home.delete(outbox);
        await run(setSyncEnabled(ownerLedger, true));
        await set(ownerLedger, "Edited by both", { amount: 3, updatedAt: new Date(Date.now() + 1000) });
        await set(ownerLedger, "Deleted by the owner", { deletedAt: new Date(), updatedAt: new Date() });
        await syncElsewhere(owner, ownerLedger);
        await sync();

        await run(queueDroppedChanges(home, syncTransport().pull));

        const queued = await home.select({ id: outbox.localId }).from(outbox);
        expect(queued.map(({ id }) => id).toSorted()).toStrictEqual(["Dinner", "Offline", "Rent"]);
        await sync();
        const seen = mockMigratedDatabase();
        await syncElsewhere(owner, seen);
        await expect(amounts(seen)).resolves.toStrictEqual({
            Ahead: 900,
            Dinner: 900,
            "Edited by both": 3,
            Later: 900,
            Offline: 778,
        });
        await set(home, "Dinner", { amount: 5 });
        await home.delete(outbox);
        await run(queueDroppedChanges(home, syncTransport().pull));
        await expect(home.select().from(outbox)).resolves.toStrictEqual([]);
    });

    it("lands another member on Personal without asking, and keeps the first one's entries", async () => {
        await joinElsewhere(second);

        await expect(signIn(second)).resolves.toBe("defer");

        expect(mockOpenProfile).toBeUndefined();
        await run(reconcileJoinedProfiles());
        await expect(openHome(second)).resolves.toBe(false);
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Rent"]);
        await expectFirstToCarryOn();
    });

    it("asks nothing and sends nothing when the shared ledger is empty", async () => {
        await joinElsewhere(second);
        await ownerLedger.update(transactions).set({ deletedAt: new Date(), updatedAt: new Date() });
        await syncElsewhere(owner, ownerLedger);

        await expect(signIn(second)).resolves.toBe("defer");

        expect(mockOpenProfile).toBeUndefined();
        await expect(serverNotes(owner)).resolves.toStrictEqual([]);
    });

    it("lands an account outside the profile on Personal and copies nothing into it", async () => {
        await expect(signIn(second)).resolves.toBe("defer");

        expect(mockOpenProfile).toBeUndefined();
        await run(reconcileJoinedProfiles());
        await expect(openHome(second)).resolves.toBe(false);
        await expect(serverNotes(second)).resolves.toStrictEqual([]);
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Rent"]);
        await expectFirstToCarryOn();
    });

    it("keeps an invite from opening a ledger that syncs as someone else", async () => {
        const code = await joinElsewhere(second);
        // The first member had gone back to Personal before their session ended.
        mockOpenProfile = undefined;
        await expect(signIn(second)).resolves.toBe("settled");
        await run(reconcileJoinedProfiles());

        await expect(join(second, code)).resolves.toBe(false);

        expect(mockOpenProfile).toBeUndefined();
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Rent"]);
        await expectFirstToCarryOn();
    });

    it("keeps the photos of the entries that wait when someone else erases everything", async () => {
        const unsent = { ...entry("Dinner"), imageUri: "file:///photos/dinner.jpg" };
        await homeLedger().insert(transactions).values(unsent);
        await signIn(second);
        await run(reconcileJoinedProfiles());
        const personal = openLedger();
        let files = ["dinner.jpg", "gone.jpg"];

        await run(wipePersonal(personal, "en", Effect.void));
        // An older erase can still owe the same file by name.
        await run(noteErasedPhotos(personal, [unsent.imageUri]));
        await run(
            clearResidue(personal, {
                clearCalculator: Effect.void,
                clearExports: Effect.void,
                clearOutcomes: () => Effect.void,
                clearSpotlight: Effect.void,
                listPhotos: () => files.map((name) => ({ modifiedAt: AT.getTime(), name })),
                openKept: openKept.pipe(Effect.orDie),
                removePhoto: (name) => {
                    files = files.filter((other) => other !== name);
                },
            })
        );

        await expect(run(Meta.get(personal, "eraseResidue"))).resolves.toBe(0);
        expect(files).toStrictEqual(["dinner.jpg"]);
    });

    it("refuses to move an entry into a ledger that syncs as someone else", async () => {
        await joinElsewhere(second);
        await signIn(second);
        await run(reconcileJoinedProfiles());
        await homeLedger().insert(accounts).values(CASH);

        await expect(run(Effect.flip(moveCoffeeHome()))).resolves.toBeInstanceOf(MoveEntryError);
        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Rent"]);
        await expectFirstToCarryOn();
    });

    const nameHomeInPersonal = () =>
        personalLedger().insert(profiles).values({ dateCreated: AT, id: HOME, name: "Home", updatedAt: AT });

    it("keeps the owner out of a member's file on the member's phone", async () => {
        await signIn(owner);
        await run(reconcileJoinedProfiles());
        await nameHomeInPersonal();

        await expect(openHome(owner)).resolves.toBe(false);
        await expect(run(Effect.flip(moveCoffeeHome()))).resolves.toBeInstanceOf(MoveEntryError);

        await expect(serverNotes(owner)).resolves.toStrictEqual(["Later", "Rent"]);
        await expectFirstToCarryOn();
    });

    it.each(["Offline", null])(
        "keeps the owner's file, with %s unsent, after a member used their phone",
        async (note) => {
            await joinElsewhere(second);
            resetJoinedProfiles();
            const ledger = mockMigratedDatabase();
            mockFiles.set(databaseNameFor(HOME), ledger);
            await run(enableSyncForAccount(ledger, owner.subject));
            await run(markAdopted(ledger, owner.subject));
            if (note !== null) {
                await ledger.insert(transactions).values(entry(note));
            }
            await nameHomeInPersonal();
            await signIn(second);
            await run(reconcileJoinedProfiles());
            expect(mockOpenProfile).toBeUndefined();

            mockAccount = owner;
            await run(reconcileJoinedProfiles());
            expect(homeLedger()).toBe(ledger);
            await expect(openHome(owner)).resolves.toBe(true);
            await sync();

            await expect(serverNotes(owner)).resolves.toStrictEqual([
                "Later",
                ...(note === null ? [] : [note]),
                "Rent",
            ]);
        }
    );

    it("drops the copy of a member the owner removed", async () => {
        await authenticatedAs(mockServer, owner).mutation(api.profileSharing.removeMember, {
            memberId: first.subject,
            profileId: HOME,
        });

        await signIn(first);
        await run(reconcileJoinedProfiles());

        expect(mockOpenProfile).toBeUndefined();
        expect(mockFiles.has(databaseNameFor(HOME))).toBe(false);
    });

    it("drops a copy with nothing unsent once an account outside the profile signs in", async () => {
        await sync();
        await signIn(second);

        await run(reconcileJoinedProfiles());

        expect(mockFiles.has(databaseNameFor(HOME))).toBe(false);
    });

    it("still asks an owner whose own profile holds data on both sides", async () => {
        resetJoinedProfiles();
        mockFiles.set(databaseNameFor(HOME), mockMigratedDatabase());
        await openLedger().insert(transactions).values(entry("Mine"));

        await expect(signIn(owner)).resolves.toBe("both");

        expect(mockOpenProfile).toBe(HOME);
        await expect(run(adoptedAccount(openLedger()))).resolves.toBeNull();
    });
});

describe("a profile made without a connection", () => {
    const LOOK_HERE = { customColor: null, emoji: "🏠", icon: null, imageColor: null, imageUri: null };
    let maker: SeededIdentity;

    beforeEach(async () => {
        vi.stubGlobal("__DEV__", false);
        mockFiles = new Map([[databaseNameFor(undefined), mockMigratedDatabase()]]);
        mockOpenProfile = undefined;
        mockNextProfile = undefined;
        await run(openProfileRegistry(openLedger()));
        resetJoinedProfiles();
        reopenDrains();
        mockServer = syncHarness();
        maker = await seedProUser(mockServer);
        mockAccount = maker;
        await dispatch(createProfileCommand, {
            accountId: maker.subject,
            currency: "EUR",
            from: openLedger(),
            id: HOME,
            identity: LOOK_HERE,
            name: "Home",
        });
    });

    it("sends nothing until the account is confirmed, then everything", async () => {
        await openLedger().insert(transactions).values(entry("Offline"));
        await sync();
        await expect(openLedger().select().from(outbox)).resolves.toStrictEqual([]);
        await expect(serverNotes(maker)).resolves.toStrictEqual([]);

        await expect(signIn(maker)).resolves.toBe("settled");
        await sync();

        const elsewhere = mockMigratedDatabase();
        await syncElsewhere(maker, elsewhere);
        await expect(notesIn(elsewhere)).resolves.toStrictEqual(["Offline"]);
        await expect(elsewhere.select().from(categories)).resolves.toHaveLength(
            (await openLedger().select().from(categories)).length
        );
        expect(Meta.getSync(elsewhere, "currency")).toBe("EUR");
    });

    it("waits for the account it was made for when someone else signs in", async () => {
        const other = await seedProUser(mockServer);
        await openLedger().insert(transactions).values(entry("Offline"));

        await signIn(other);
        expect(mockOpenProfile).toBeUndefined();
        await expect(serverNotes(other)).resolves.toStrictEqual([]);

        mockAccount = maker;
        await expect(openHome(maker)).resolves.toBe(true);
        await expect(signIn(maker)).resolves.toBe("settled");
        await sync();
        await expect(serverNotes(maker)).resolves.toStrictEqual(["Offline"]);
    });

    /** Everything erased here, and the app opened again on Personal. */
    const eraseEverything = async () => {
        const personal = personalLedger();
        mockOpenProfile = undefined;
        await run(tombstoneProfiles(personal, Date.now(), []));
        await run(wipePersonal(personal, "en", Effect.void));
        await run(openProfileRegistry(personal));
    };

    it("goes unsent with everything else its maker erases", async () => {
        await openLedger().insert(transactions).values(entry("Offline"));
        await eraseEverything();
        expect(mockFiles.has(databaseNameFor(HOME))).toBe(false);
        await expect(serverNotes(maker)).resolves.toStrictEqual([]);
    });

    it("stays with its photos when someone else erases everything", async () => {
        const other = await seedProUser(mockServer);
        await openLedger().insert(transactions).values(entry("Offline"));
        await signIn(other);
        await expect(signIn(other)).resolves.toBe("settled");
        await eraseEverything();

        await expect(run(Effect.scoped(openKept))).resolves.toContain(homeLedger());
        await expect(serverNotes(other)).resolves.toStrictEqual([]);
        mockOpenProfile = HOME;
        await expect(signIn(maker)).resolves.toBe("settled");
        await sync();
        await expect(serverNotes(maker)).resolves.toStrictEqual(["Offline"]);
    });

    it("lets an erase made elsewhere win over what this phone had before it", async () => {
        const plan = { amount: 500, id: "main", type: 1 };
        await openLedger()
            .insert(mainBudget)
            .values({ ...plan, updatedAt: AT });
        const elsewhere = mockMigratedDatabase();
        await run(setSyncEnabled(elsewhere, true));
        await elsewhere.insert(mainBudget).values({ ...plan, updatedAt: AT });
        await syncElsewhere(maker, elsewhere);
        await run(eraseLedger(elsewhere, "everything"));
        await syncElsewhere(maker, elsewhere);

        await expect(signIn(maker)).resolves.toBe("settled");
        await sync();
        await syncElsewhere(maker, elsewhere);

        for (const phone of [openLedger(), elsewhere]) {
            const [row] = await phone.select().from(mainBudget);
            expect(row?.deletedAt).not.toBeNull();
        }
    });

    it("keeps both phones' entries without asking when another one wrote in it first", async () => {
        const elsewhere = mockMigratedDatabase();
        await run(setSyncEnabled(elsewhere, true));
        await elsewhere.insert(transactions).values(entry("Elsewhere"));
        await syncElsewhere(maker, elsewhere);
        await openLedger().insert(transactions).values(entry("Offline"));

        await expect(signIn(maker)).resolves.toBe("settled");
        await sync();

        await expect(notesIn(openLedger())).resolves.toStrictEqual(["Elsewhere", "Offline"]);
        await expect(serverNotes(maker)).resolves.toStrictEqual(["Elsewhere", "Offline"]);
    });
});

describe("a ledger another account left on this phone", () => {
    let ana: SeededIdentity;
    let bea: SeededIdentity;

    const add = (note: string) => openLedger().insert(transactions).values(entry(note));

    /** Another phone of this account, with nothing of its own. */
    const phoneOf = async (account: SeededIdentity) => {
        const here = mockAccount;
        const phone = mockMigratedDatabase();
        await run(setSyncEnabled(phone, true));
        mockAccount = account;
        await run(runSync(phone, syncTransport()));
        mockAccount = here;
        return phone;
    };

    const onServer = async (account: SeededIdentity) => notesIn(await phoneOf(account));

    /** Signs in as the app does: the ledger opens, and its sync with it, only once nothing is left to answer. */
    const open = async (account: SeededIdentity) => {
        const outcome = await signIn(account);
        if (outcome === "settled") {
            await run(resumeSync(openLedger(), account.subject));
            await sync();
        }
        return outcome;
    };

    const answer = async (question: AdoptionQuestion, choice: AdoptionChoice) => {
        await dispatch(completeAdoptionCommand, { accountId: mockAccount.subject, choice, db: openLedger(), question });
        await sync();
    };

    beforeEach(async () => {
        vi.stubGlobal("__DEV__", false);
        const personal = mockMigratedDatabase();
        await run(seedCategories(personal, "en"));
        mockFiles = new Map([[databaseNameFor(undefined), personal]]);
        mockOpenProfile = undefined;
        mockNextProfile = undefined;
        await run(openProfileRegistry(personal));
        resetJoinedProfiles();
        reopenDrains();
        mockServer = syncHarness();
        ana = await seedProUser(mockServer);
        bea = await seedProUser(mockServer);
        await add("Rent");
        await open(ana);
        await add("Unsent");
    });

    const beaHasEntries = async () => {
        const phone = mockMigratedDatabase();
        await run(setSyncEnabled(phone, true));
        await phone.insert(transactions).values(entry("Lunch"));
        mockAccount = bea;
        await run(runSync(phone, syncTransport()));
        mockAccount = ana;
    };

    const ENDINGS: [string, () => Promise<unknown>][] = [
        ["signed out", signOut],
        ["lost its session", async () => undefined],
    ];

    it.each(ENDINGS)(
        "sends nothing to an empty account, and all of it to its own once back, when it %s",
        async (_, end) => {
            await end();
            await expect(open(bea)).resolves.toBe("anothers");
            await signOut();
            await expect(onServer(bea)).resolves.toStrictEqual([]);

            await expect(open(ana)).resolves.toBe("settled");
            await expect(onServer(ana)).resolves.toStrictEqual(["Rent", "Unsent"]);
            await expect(openLedger().select().from(outbox)).resolves.toHaveLength(0);
        }
    );

    it.each(ENDINGS)("keeps what waits while an account with entries has not answered, when it %s", async (_, end) => {
        await beaHasEntries();
        await end();
        await expect(open(bea)).resolves.toBe("both-anothers");
        await signOut();
        await expect(onServer(bea)).resolves.toStrictEqual(["Lunch"]);

        await expect(open(ana)).resolves.toBe("settled");
        await expect(onServer(ana)).resolves.toStrictEqual(["Rent", "Unsent"]);
    });

    it("copies it to the new account when that is the answer, and the first one keeps only what it had", async () => {
        await signOut();
        await open(bea);
        await answer("anothers", "merge");

        await expect(onServer(bea)).resolves.toStrictEqual(["Rent", "Unsent"]);
        await expect(onServer(ana)).resolves.toStrictEqual(["Rent"]);
    });

    it("starts empty with the starting categories and the currency, and nothing of the first account goes up", async () => {
        const at = new Date(1000);
        await run(Meta.set(openLedger(), "currency", "VES"));
        await openLedger().insert(profiles).values({ dateCreated: at, id: HOME, name: "Hers", updatedAt: at });
        await signOut();
        await open(bea);
        await answer("anothers", "start-empty");

        const elsewhere = await phoneOf(bea);
        await expect(notesIn(elsewhere)).resolves.toStrictEqual([]);
        await expect(elsewhere.select().from(profiles)).resolves.toHaveLength(0);
        await expect(elsewhere.select().from(categories)).resolves.toHaveLength(14);
        await expect(run(Meta.get(elsewhere, "currency"))).resolves.toBe("VES");
        await expect(onServer(ana)).resolves.toStrictEqual(["Rent"]);
    });

    it("asks again instead of acting when the account got entries after the question", async () => {
        await signOut();
        await open(bea);
        await beaHasEntries();
        mockAccount = bea;
        await answer("anothers", "start-empty");

        await expect(notesIn(openLedger())).resolves.toStrictEqual(["Rent", "Unsent"]);
        await expect(run(adoptedAccount(openLedger()))).resolves.toBe(ana.subject);
    });

    it("keeps the photos of the first account's profiles after starting empty", async () => {
        const at = new Date(1000);
        mockFiles.set(databaseNameFor(HOME), mockMigratedDatabase());
        await openLedger().insert(profiles).values({ dateCreated: at, id: HOME, name: "Hers", updatedAt: at });
        await signOut();
        await open(bea);
        await answer("anothers", "start-empty");

        expect(deviceHasProfiles()).toBe(true);
    });

    it("keeps in the queue what reaches the server only after another account signed in", async () => {
        mockArrivesAs = bea;
        await sync().catch(() => undefined);
        mockArrivesAs = null;
        await expect(openLedger().select().from(outbox)).resolves.toHaveLength(1);
        await expect(onServer(bea)).resolves.toStrictEqual([]);

        await sync();
        await expect(onServer(ana)).resolves.toStrictEqual(["Rent", "Unsent"]);
    });

    it("keeps what waits when the second account is deleted before it answered", async () => {
        await signOut();
        await open(bea);
        await dispatch(deleteAccountCommand, {
            action: "deleteCloud",
            allowLocal: () => undefined,
            db: openLedger(),
            navigateToLedger: () => undefined,
            navigateToOnboarding: () => undefined,
            userId: bea.subject,
        });

        await expect(open(ana)).resolves.toBe("settled");
        await expect(onServer(ana)).resolves.toStrictEqual(["Rent", "Unsent"]);
    });

    it("asks about an own profile of the first account too", async () => {
        await dispatch(createProfileCommand, {
            accountId: ana.subject,
            currency: "USD",
            from: openLedger(),
            id: HOME,
            identity: { ...LOOK, imageUri: null },
            name: "Home",
        });
        await add("Paint");
        await open(ana);
        await expect(run(adoptedAccount(openLedger()))).resolves.toBe(ana.subject);

        await expect(open(bea)).resolves.toBe("anothers");
    });

    describe("without entries", () => {
        beforeEach(async () => {
            await sync();
            await openLedger().delete(transactions);
            await beaHasEntries();
        });

        it("is replaced without a question once everything in it is sent", async () => {
            await signOut();
            await expect(open(bea)).resolves.toBe("settled");
            await expect(notesIn(openLedger())).resolves.toStrictEqual(["Lunch"]);
        });

        it("asks when an entry is saved between the check and the switch to an empty account", async () => {
            await signOut();
            const third = await seedProUser(mockServer);
            const saved = Effect.gen(function* save() {
                yield* Effect.sleep("300 millis");
                yield* Effect.promise(() => add("Late"));
            });
            const saving = run(transaction(openLedger(), saved, String));

            await expect(open(third)).resolves.toBe("anothers");
            await saving;
            await expect(notesIn(openLedger())).resolves.toStrictEqual(["Late"]);
        });

        it("asks over a tag or a setting that was not sent", async () => {
            await run(Meta.set(openLedger(), "currency", "VES"));
            await signOut();
            await expect(open(bea)).resolves.toBe("both-anothers");

            await signOut();
            await open(ana);
            await openLedger().insert(tags).values({ id: "trip", name: "Trip", updatedAt: AT });
            await signOut();
            await expect(open(bea)).resolves.toBe("both-anothers");
        });
    });

    it("goes up without a question once the first account's deletion completed, also while the app was closed", async () => {
        await signOut();
        mockDeletion = ana.subject;
        mockAccount = bea;
        setCloudSession("account", bea.subject);
        const report = vi.fn();
        await dispatch(reconcileLedgerCommand, { db: openLedger(), report, slot: createAdoptionSlot(bea.subject) });
        mockDeletion = null;

        expect(report).toHaveBeenCalledWith("settled");
        await sync();
        await expect(onServer(bea)).resolves.toStrictEqual(["Rent", "Unsent"]);
    });
});
