import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { FunctionReference } from "convex/server";
import { getFunctionName, makeFunctionReference } from "convex/server";
import { and, eq, isNull, ne } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { asCloudCall } from "@/lib/fake-cloud";

import {
    authenticatedAs,
    seedAuthUser,
    seedProUser,
    syncHarness,
} from "../../../../packages/backend/confect/test.helpers";
import type { SeededIdentity } from "../../../../packages/backend/confect/test.helpers";

interface Phone {
    account: SeededIdentity | null;
    readonly db: Database;
    guestId?: string;
    online: boolean;
    /** How far its clock is ahead of the server's. The time the tests set is the phone's. */
    runs?: number;
}

let mockPhone: Phone;
let mockServer: ReturnType<typeof syncHarness>;
let mockProfile: string | undefined;
let mockCalls: string[] = [];
/** The one call the server fails. */
let mockDown: string | null = null;
let mockEmptied: (() => null) | null = null;
/** Runs once, between the answer of the server to this call and the phone getting it. */
let mockBeforeAnswer: { readonly call: string; readonly run: () => Promise<void> } | null = null;

/** Runs with the server's time, which is not the phone's when its clock is off. */
const mockOnServer = async <A>(answer: () => Promise<A>): Promise<A> => {
    const runs = mockPhone.runs ?? 0;
    vi.setSystemTime(Date.now() - runs);
    try {
        return await answer();
    } finally {
        vi.setSystemTime(Date.now() + runs);
    }
};

const mockUserId = () => mockPhone.account?.userId ?? mockPhone.guestId ?? null;
const mockCall = (reference: FunctionReference<"mutation" | "query"> | string, args: Record<string, unknown>) =>
    asCloudCall(async () => {
        const name = typeof reference === "string" ? reference : getFunctionName(reference);
        const { account, online } = mockPhone;
        if (!online) {
            throw new Error("offline");
        }
        mockCalls.push(name);
        if (name === mockDown) {
            throw new Error("server down");
        }
        if (name === "dataErasure:emptied" && mockEmptied !== null) {
            return mockEmptied();
        }
        const answer: unknown = await mockOnServer(async () => {
            // The server treats a guest as nobody everywhere but in Ori.
            if (account === null) {
                return name === "oriChats:serverTime" ? Date.now() : true;
            }
            const as = authenticatedAs(mockServer, account);
            return name.startsWith("sync:pullSince") || name === "dataErasure:emptied"
                ? await as.query(makeFunctionReference<"query">(name), args)
                : await as.mutation(makeFunctionReference<"mutation">(name), args);
        });
        if (mockBeforeAnswer?.call === name && answer !== null) {
            const { run: between } = mockBeforeAnswer;
            mockBeforeAnswer = null;
            await between();
        }
        return answer;
    })();

vi.mock("expo-notifications", () => ({}));
vi.mock("@/lib/photo-storage", () => ({ photoFiles: {} }));
vi.mock("@/data/profile-ledger-files", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/profile-ledger-files")>()),
    profileLedgerIds: () => [],
}));
vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => mockProfile,
}));
vi.mock("@/data/profile-registry", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/profile-registry")>()),
    profileRegistry: () => mockPhone.db,
}));
vi.mock("@/lib/auth-client", () => ({ authClient: null, storedCookie: () => "" }));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    awaitAnyAccount: (await import("effect/Effect")).void,
    callsRunAs: (subject: string | null) => subject === null || mockPhone.account?.userId === subject,
    cloudMutation: (reference: string, args: Record<string, unknown> = {}) => mockCall(reference, args),
    cloudQuery: (reference: string, args: Record<string, unknown> = {}) => mockCall(reference, args),
    connectedUserId: () => mockUserId(),
    isCloudAccount: () => mockPhone.account !== null,
    reachableUserId: () => (mockPhone.online ? mockUserId() : null),
}));

import { Meta } from "@/data/app-meta-core";
import { buildArchive, restoreArchive } from "@/data/archive-core";
import { seedCategories } from "@/data/categories-core";
import { clearResidue, EraseResidueError } from "@/data/erased-traces";
import type { ResidueStores } from "@/data/erased-traces";
import { inboundPendingWrite } from "@/data/inbound-writes";
import type { InboxRow } from "@/data/inbound-writes";
import { completeAdoption, prepareAccountAdoption } from "@/data/ledger-adoption";
import { applyPendingWrites } from "@/data/pending-writes-core";
import { backfillRecurring } from "@/data/recurrence-backfill";
import { runSync } from "@/data/sync-engine-core";
import { enableSyncForAccount, enqueueAllForSync, setSyncEnabled } from "@/data/sync-outbox-core";
import type { Database } from "@/db/client";
import { accounts, categories, outbox, profiles, transactions } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { transaction } from "@/db/transaction";
import { choiceActions } from "@/domain/ledger-adoption";
import { adoptionEngine } from "@/lib/adoption-engine";
import { syncTransport } from "@/lib/cloud-sync";
import type { PendingWrite } from "@/lib/queue-file";
import { appRuntime } from "@/lib/runtime";
import { subscribeSyncNudge } from "@/lib/sync-nudge";

import { api } from "../../../../packages/backend/convex/_generated/api";
import { eraseEverythingCommand, reconcileAdoption } from "./lifecycle-commands";
import { settleErasures } from "./ori-erasures";

const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";
const WORK = "5d2e7a14-93b8-4f61-8c0d-1e6b3f9a2c47";
const LOOK = { customColor: null, emoji: "🏠", icon: null, imageColor: null, imageKey: null, name: "Home" };
const START = Date.UTC(2026, 11, 28, 12);
const MINUTE = 60_000;

const run = Effect.runPromise;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

async function phoneOf(account: SeededIdentity | null): Promise<Phone> {
    const db = transactionalDatabase();
    await run(seedCategories(db, "en"));
    if (account !== null) {
        await run(Meta.set(db, "ledgerAdoption", account.userId));
        await run(setSyncEnabled(db, true));
        await run(enqueueAllForSync(db));
    }
    return { account, db, online: true };
}

async function log({ db }: Phone, note: string) {
    const at = new Date();
    await db.insert(transactions).values({
        amount: 20,
        date: at,
        day: at,
        id: crypto.randomUUID(),
        income: false,
        month: at,
        note,
        updatedAt: at,
    });
}

async function sync(phone: Phone) {
    mockPhone = phone;
    // One pass to send and read, one more to read what the server left in place of what it refused.
    await run(runSync(phone.db, syncTransport()));
    await run(runSync(phone.db, syncTransport()));
}

async function settle(phone: Phone) {
    mockPhone = phone;
    await run(settleErasures(phone.db));
}

const STORES: ResidueStores = {
    clearCalculator: Effect.void,
    clearExports: Effect.void,
    clearOutcomes: () => Effect.void,
    clearSpotlight: Effect.void,
    listPhotos: () => [],
    openKept: Effect.succeed([]),
    removePhoto: () => undefined,
};

async function eraseEverything(phone: Phone, stores = STORES) {
    mockPhone = phone;
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    const session = { accountId: phone.account?.userId ?? null, billingId: mockUserId() };
    const result = await eraseEverythingCommand.run(registry, { ...session, db: phone.db, stores });
    registry.dispose();
    return AsyncResult.isSuccess(result);
}

const notesOn = async ({ db }: Phone) =>
    (await db.select().from(transactions).where(isNull(transactions.deletedAt))).map((row) => row.note).sort();
const categoriesOn = async ({ db }: Phone) =>
    (await db.select().from(categories).where(isNull(categories.deletedAt))).map((row) => row.id).sort();
const profilesOn = async ({ db }: Phone) =>
    (await db.select().from(profiles).where(isNull(profiles.deletedAt))).map((row) => row.id);

beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ["Date"] });
    vi.stubEnv("PROFILE_SHARING", "true");
    mockServer = syncHarness();
    mockProfile = undefined;
    mockCalls = [];
    mockBeforeAnswer = null;
    mockDown = null;
    mockEmptied = null;
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe("erasing everything", () => {
    it("reaches a phone that was offline with unsent changes, and leaves both like new", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        const atFirst = await categoriesOn(phone);
        await phone.db.insert(accounts).values({
            currency: "USD",
            dateCreated: new Date(),
            id: "checking",
            initialBalanceDate: new Date(),
            name: "Checking",
            updatedAt: new Date(),
        });
        await log(phone, "synced");
        await sync(phone);
        await sync(tablet);
        await run(Meta.set(tablet.db, "walletCards", [{ accountId: "checking", lastAt: START, text: "Visa 1234" }]));
        tablet.online = false;

        pass(MINUTE);
        await log(tablet, "unsent");
        await tablet.db.update(accounts).set({ name: "Renamed", updatedAt: new Date() });
        await tablet.db.update(categories).set({ name: "Renamed", updatedAt: new Date() });
        pass(MINUTE);
        await expect(eraseEverything(phone)).resolves.toBeTruthy();
        await settle(phone);
        await log(phone, "new on the phone");
        pass(MINUTE);
        await log(tablet, "new on the tablet");
        await sync(phone);
        tablet.online = true;
        await sync(tablet);
        await sync(phone);

        for (const device of [phone, tablet]) {
            await expect(notesOn(device)).resolves.toStrictEqual(["new on the phone", "new on the tablet"]);
            await expect(categoriesOn(device)).resolves.toStrictEqual(atFirst);
            await expect(device.db.select().from(accounts).where(isNull(accounts.deletedAt))).resolves.toHaveLength(0);
            await expect(
                device.db.select().from(categories).where(eq(categories.name, "Renamed"))
            ).resolves.toHaveLength(0);
        }
        await expect(run(Meta.get(tablet.db, "walletCards"))).resolves.toStrictEqual([]);
    });

    it("refuses once what a phone still had to send from before it signed out", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        await run(enableSyncForAccount(tablet.db, ana.userId));
        await log(phone, "synced");
        await sync(phone);
        await sync(tablet);
        await run(setSyncEnabled(tablet.db, false));
        await log(tablet, "unsent");
        await tablet.db
            .update(transactions)
            .set({ note: "changed", updatedAt: new Date() })
            .where(eq(transactions.note, "synced"));
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        pass(MINUTE);

        await run(setSyncEnabled(tablet.db, true));
        await sync(tablet);
        await sync(phone);

        for (const device of [phone, tablet]) {
            await expect(notesOn(device)).resolves.toStrictEqual([]);
            await expect(device.db.select().from(outbox)).resolves.toStrictEqual([]);
        }
    });

    it("leaves the starting categories on every phone, also when the one that erased does not sync", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        const atFirst = await categoriesOn(phone);
        await sync(phone);
        await sync(tablet);
        await run(setSyncEnabled(phone.db, false));
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        await sync(tablet);
        const later = await phoneOf(ana);
        await later.db.delete(categories);
        await sync(later);
        for (const device of [phone, tablet, later]) {
            await expect(categoriesOn(device)).resolves.toStrictEqual(atFirst);
        }

        const [gone] = atFirst;
        pass(MINUTE);
        const at = new Date();
        await tablet.db
            .update(categories)
            .set({ deletedAt: at, updatedAt: at })
            .where(eq(categories.id, gone ?? ""));
        await sync(tablet);
        await sync(later);
        for (const device of [tablet, later]) {
            await expect(categoriesOn(device)).resolves.toStrictEqual(atFirst.slice(1));
        }
    });

    it("asked offline, brings nothing back until the server erased too, however late", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        await log(phone, "old");
        await sync(phone);
        phone.online = false;
        pass(MINUTE);
        await expect(eraseEverything(phone)).resolves.toBeTruthy();
        await expect(notesOn(phone)).resolves.toStrictEqual([]);
        pass(MINUTE);
        await log(phone, "new");

        // Back online, and the sync goes before the erase.
        phone.online = true;
        pass(24 * 60 * MINUTE);
        await expect(sync(phone)).rejects.toThrow();
        await expect(notesOn(phone)).resolves.toStrictEqual(["new"]);

        let woken = 0;
        const stop = subscribeSyncNudge(() => {
            woken += 1;
        });
        await settle(phone);
        stop();
        expect(woken).toBe(1);
        await sync(phone);
        await expect(notesOn(phone)).resolves.toStrictEqual(["new"]);
        await expect(run(Meta.get(phone.db, "oriChatErasures"))).resolves.toStrictEqual([]);
    });

    it("waits for the person who asked, and never touches the next one on the phone", async () => {
        const ana = await seedAuthUser(mockServer);
        const luis = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const luisPhone = await phoneOf(luis);
        await log(phone, "Ana's");
        await sync(phone);
        await log(luisPhone, "Luis's");
        await sync(luisPhone);

        phone.online = false;
        pass(MINUTE);
        await eraseEverything(phone);
        Object.assign(phone, { account: luis, online: true });
        await settle(phone);
        await sync(luisPhone);
        await expect(notesOn(luisPhone)).resolves.toStrictEqual(["Luis's"]);

        phone.account = ana;
        await settle(phone);
        const other = await phoneOf(ana);
        await sync(other);
        await expect(notesOn(other)).resolves.toStrictEqual([]);
    });

    it("keeps a profile that is shared, and takes the person's other ones", async () => {
        const ana = await seedProUser(mockServer);
        const phone = await phoneOf(ana);
        const made = new Date();
        await phone.db.insert(profiles).values([
            { dateCreated: made, id: HOME, name: "Home", updatedAt: made },
            { dateCreated: made, id: WORK, name: "Work", updatedAt: made },
        ]);
        await sync(phone);
        const { code } = await authenticatedAs(mockServer, ana).mutation(api.profileSharing.createInvite, {
            look: LOOK,
            profileId: HOME,
        });
        await authenticatedAs(mockServer, await seedAuthUser(mockServer)).mutation(api.profileSharing.claim, { code });

        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        await expect(profilesOn(phone)).resolves.toStrictEqual([HOME]);
        await sync(phone);
        await expect(profilesOn(phone)).resolves.toStrictEqual([HOME]);
    });

    it("is refused inside a profile", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        await log(phone, "kept");
        mockProfile = HOME;
        await expect(eraseEverything(phone)).resolves.toBeFalsy();
        await expect(notesOn(phone)).resolves.toStrictEqual(["kept"]);
    });

    it("erases only here for a guest, whose chats are all the server has", async () => {
        const phone: Phone = { ...(await phoneOf(null)), guestId: "guest-1" };
        const made = new Date();
        await phone.db.insert(profiles).values({ dateCreated: made, id: WORK, name: "Work", updatedAt: made });
        await log(phone, "old");
        await eraseEverything(phone);
        await settle(phone);

        await expect(notesOn(phone)).resolves.toStrictEqual([]);
        await expect(profilesOn(phone)).resolves.toStrictEqual([]);
        expect(mockCalls).toContain("oriChats:removeAll");
        expect(mockCalls).not.toContain("dataErasure:erase");
    });

    it("lets a backup and a guest's older ledger into the account afterwards", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        await log(phone, "backed up");
        await sync(phone);
        const backup = await run(buildArchive(phone.db, new Date()));
        const guest = await phoneOf(null);
        await log(guest, "guest's");
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        await sync(phone);

        pass(MINUTE);
        await run(restoreArchive(phone.db, backup));
        await sync(phone);
        const signedIn: Phone = { ...guest, account: ana };
        mockPhone = signedIn;
        await run(completeAdoption(guest.db, adoptionEngine(guest.db, ana.userId), choiceActions("merge"), ana.userId));
        await sync(signedIn);
        await sync(phone);

        for (const device of [phone, signedIn]) {
            await expect(notesOn(device)).resolves.toStrictEqual(["backed up", "guest's"]);
        }
    });

    it.each(["its own ledger", "nothing"])(
        "leaves what a phone noted as a guest, which signs in long after with %s",
        async (brought) => {
            const owner = await seedProUser(mockServer);
            const guest = await phoneOf(null);
            const answer = {
                categoryName: "Fun",
                domain: null,
                emoji: null,
                isNewCategory: false,
                parentCategoryName: null,
                tags: [],
            };
            const book = { cafe: { answer, expiresAt: Date.now() + 600 * MINUTE } };
            await run(Meta.set(guest.db, "merchantBook", book));
            const waits = { amount: 5, category: null, date: Date.now(), id: "waits", income: false, note: "waits" };
            if (brought !== "nothing") {
                await log(guest, "guest");
                await run(Meta.set(guest.db, "autologWaiting", [waits]));
            }
            pass(MINUTE);
            const phone = await phoneOf(owner);
            await sync(phone);
            await eraseEverything(phone);
            await settle(phone);
            pass(MINUTE);
            if (brought === "nothing") {
                await log(phone, "since");
            }
            await sync(phone);

            mockPhone = { ...guest, account: owner };
            const actions = choiceActions(brought === "nothing" ? "keep-account" : "merge");
            await run(completeAdoption(guest.db, adoptionEngine(guest.db, owner.userId), actions, owner.userId));
            await sync({ ...guest, account: owner });

            await expect(run(Meta.get(guest.db, "merchantBook"))).resolves.toStrictEqual(book);
            const waiting = await run(Meta.get(guest.db, "autologWaiting"));
            await run(applyPendingWrites(guest.db, [...waiting], new Date()));
            await sync({ ...guest, account: owner });
            await sync(phone);
            await expect(notesOn(phone)).resolves.toStrictEqual(brought === "nothing" ? ["since"] : ["guest", "waits"]);
        }
    );

    it("goes on clearing the files after the app closed on it, and leaves one a new entry has", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const withPhoto = async (note: string, imageUri: string) => {
            await log(phone, note);
            await phone.db.update(transactions).set({ imageUri }).where(eq(transactions.note, note));
        };
        await withPhoto("old", "file:///photos/old.jpg");
        await withPhoto("copied", "file:///photos/both.jpg");
        const closed = { ...STORES, openKept: Effect.fail(new EraseResidueError({ cause: "closed" })) };
        await expect(eraseEverything(phone, closed)).resolves.toBeFalsy();
        await expect(notesOn(phone)).resolves.toStrictEqual([]);
        await withPhoto("new", "file:///photos/both.jpg");

        const removed: string[] = [];
        const stores = { ...STORES, removePhoto: (name: string) => removed.push(name) };
        await run(clearResidue(phone.db, stores));
        await run(clearResidue(phone.db, stores));
        expect(removed).toStrictEqual(["old.jpg"]);
    });

    it("leaves the profiles of the next person alone when they sign in before the answer arrives", async () => {
        const ana = await seedProUser(mockServer);
        const luis = await seedProUser(mockServer);
        const phone = await phoneOf(ana);
        await sync(phone);
        phone.online = false;
        pass(MINUTE);
        await eraseEverything(phone);
        phone.online = true;
        mockBeforeAnswer = {
            call: "dataErasure:emptied",
            run: async () => {
                const made = new Date(START - MINUTE);
                phone.account = luis;
                await run(Meta.set(phone.db, "ledgerAdoption", luis.userId));
                await phone.db
                    .insert(profiles)
                    .values({ dateCreated: made, id: WORK, name: "Luis's", updatedAt: made });
            },
        };
        await settle(phone);
        expect(mockBeforeAnswer).toBeNull();
        await expect(profilesOn(phone)).resolves.toStrictEqual([WORK]);
    });

    it("leaves the next person's profiles alone when their ledger got here and nothing else did", async () => {
        const ana = await seedProUser(mockServer);
        const luis = await seedProUser(mockServer);
        const luisPhone = await phoneOf(luis);
        const made = new Date(START - MINUTE);
        await luisPhone.db.insert(profiles).values({ dateCreated: made, id: WORK, name: "Luis's", updatedAt: made });
        await sync(luisPhone);
        const phone = await phoneOf(ana);
        await sync(phone);
        phone.online = false;
        pass(MINUTE);
        await eraseEverything(phone);

        Object.assign(phone, { account: luis, online: true });
        await run(prepareAccountAdoption(phone.db, luis.userId));
        // The app closes before the last step of the adoption, and Ana signs in again.
        await run(
            completeAdoption(
                phone.db,
                adoptionEngine(phone.db, luis.userId),
                choiceActions("keep-account"),
                luis.userId,
                () => Effect.void
            )
        );
        phone.account = ana;
        await settle(phone);
        expect(mockCalls).toContain("dataErasure:emptied");
        await expect(profilesOn(phone)).resolves.toStrictEqual([WORK]);
    });

    it("applies nothing once someone else is signed in, and goes on when the person is back", async () => {
        const ana = await seedProUser(mockServer);
        const phone = await phoneOf(ana);
        const made = new Date();
        await phone.db.insert(profiles).values({ dateCreated: made, id: WORK, name: "Work", updatedAt: made });
        await sync(phone);
        pass(MINUTE);
        await eraseEverything(phone);
        const luis = await seedProUser(mockServer);
        mockBeforeAnswer = {
            call: "dataErasure:emptied",
            run: async () => {
                phone.account = luis;
            },
        };
        await settle(phone);
        await expect(profilesOn(phone)).resolves.toStrictEqual([WORK]);
        phone.account = ana;
        await settle(phone);
        await expect(profilesOn(phone)).resolves.toStrictEqual([]);
        await expect(run(Meta.get(phone.db, "oriChatErasures"))).resolves.toStrictEqual([]);
    });

    it("drops a page that was on its way when the ledger was emptied", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        await log(phone, "old");
        await sync(phone);
        const later = await phoneOf(phone.account);
        pass(MINUTE);
        mockBeforeAnswer = {
            call: "sync:pullSinceV2",
            run: async () => {
                later.online = false;
                await eraseEverything(later);
            },
        };
        mockPhone = later;
        await expect(run(runSync(later.db, syncTransport()))).rejects.toThrow();
        await expect(notesOn(later)).resolves.toStrictEqual([]);
        await expect(run(Meta.get(later.db, "syncCursor"))).resolves.toBe(0);
    });

    it("does nothing for an erase that was not saved", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        await log(phone, "kept");
        await sync(phone);
        const removed: string[] = [];
        const stores = { ...STORES, removePhoto: (name: string) => removed.push(name) };
        const { promise: saved, resolve: finish } = Promise.withResolvers<null>();
        const { promise: asked, resolve: ask } = Promise.withResolvers<null>();
        const askedAt = Date.now();
        const saving = run(
            transaction(
                phone.db,
                Effect.gen(function* fails() {
                    yield* Meta.set(phone.db, "erasedPhotos", ["kept.jpg"]);
                    yield* Meta.set(phone.db, "oriChatErasures", [
                        { askedAt, before: null, everything: true, userId: ana.userId },
                    ]);
                    ask(null);
                    yield* Effect.promise(() => saved);
                    return yield* Effect.fail("disk full");
                }),
                String
            ).pipe(Effect.ignore)
        );
        await asked;
        const working = Promise.all([settle(phone), run(clearResidue(phone.db, stores))]);
        await new Promise((resolve) => {
            setTimeout(resolve, 50);
        });
        finish(null);
        await Promise.all([saving, working]);
        expect(mockCalls).not.toContain("dataErasure:erase");
        expect(removed).toStrictEqual([]);
    });

    it("leaves out what was captured before it and filed after, on every phone", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        await sync(phone);
        await sync(tablet);
        const captured = (id: string): PendingWrite => ({
            amount: 5,
            category: null,
            date: Date.now(),
            id,
            income: false,
            note: id,
        });
        const file = ({ db }: Phone, ...jobs: PendingWrite[]) => run(applyPendingWrites(db, jobs, new Date()));
        const old = captured("before");
        const inbound = { ...captured("inbound:1"), note: "from an automation" };
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        pass(MINUTE);
        // The tablet files it before it hears of the erase, the phone after.
        await file(tablet, old, captured("since"));
        await file(phone, { ...old, id: "before too" }, inbound);
        await sync(tablet);
        await file(tablet, { ...old, id: "late" });
        await sync(tablet);
        await sync(phone);
        await sync(tablet);
        for (const device of [phone, tablet]) {
            await expect(notesOn(device)).resolves.toStrictEqual(["from an automation", "since"]);
        }
    });

    it("takes what a capture was filing while it ran", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const old: PendingWrite = {
            amount: 5,
            category: null,
            date: Date.now(),
            id: "old",
            income: false,
            note: "old",
        };
        pass(MINUTE);
        const { promise: busy, resolve: free } = Promise.withResolvers<null>();
        // Both wait for the same write, the capture first.
        const writing = run(
            transaction(
                phone.db,
                Effect.promise(() => busy),
                String
            )
        );
        const filing = run(applyPendingWrites(phone.db, [old], new Date()));
        await new Promise((resolve) => {
            setTimeout(resolve, 20);
        });
        const erasing = eraseEverything(phone);
        await new Promise((resolve) => {
            setTimeout(resolve, 20);
        });
        free(null);
        await Promise.all([writing, filing, erasing]);
        await expect(notesOn(phone)).resolves.toStrictEqual([]);
    });

    it.each([-120 * MINUTE, 120 * MINUTE])("tells a capture from before from a new one, %i ms ahead", async (runs) => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet: Phone = { ...(await phoneOf(ana)), runs };
        await sync(phone);
        const onTablet = async (act: () => Promise<unknown>) => {
            pass(runs);
            await act();
            pass(-runs);
        };
        const captured = (id: string): PendingWrite => ({
            amount: 5,
            category: null,
            date: Date.now(),
            id,
            income: false,
            note: id,
        });
        let before: PendingWrite | null = null;
        await onTablet(async () => {
            await sync(tablet);
            before = captured("before");
        });
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        pass(MINUTE);
        await onTablet(async () => {
            await sync(tablet);
            await run(applyPendingWrites(tablet.db, [before ?? captured("none"), captured("since")], new Date()));
        });
        await expect(notesOn(tablet)).resolves.toStrictEqual(["since"]);
    });

    it("drops the automations that were waiting before it, whatever day the purchase was", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        await sync(phone);
        await sync(tablet);
        const waiting = (note: string, date: number): PendingWrite => ({
            ...inboundPendingWrite(
                {
                    // SAFETY: only its text is read here.
                    id: note as InboxRow["id"],
                    receivedAt: Date.now(),
                    write: { amount: 5, date, income: false, note },
                },
                Date.now()
            ),
        });
        await run(Meta.set(tablet.db, "autologWaiting", [waiting("old", Date.now() + 60 * MINUTE)]));
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        pass(MINUTE);
        const old = await run(Meta.get(tablet.db, "autologWaiting"));
        await run(Meta.set(tablet.db, "autologWaiting", [...old, waiting("new", START - 24 * 60 * MINUTE)]));
        await sync(tablet);
        const left = await run(Meta.get(tablet.db, "autologWaiting"));
        expect(left.map(({ note }) => note)).toStrictEqual(["new"]);
    });

    it.each([
        { asked: "before it", received: "before it", stays: false },
        { asked: "after it", received: "before it", stays: false },
        { asked: "after it", received: "after it", stays: true },
    ])("files an automation asked for $asked and received $received: $stays", async ({ asked, received, stays }) => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        await sync(phone);
        await sync(tablet);
        const early = Date.now();
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        pass(MINUTE);
        await sync(tablet);
        const moment = (when: string) => (when === "before it" ? early : Date.now());
        const row: InboxRow = {
            // SAFETY: only its text is read here.
            id: "automation" as InboxRow["id"],
            receivedAt: moment(received),
            write: { amount: 5, date: START, income: false, note: "Bakery" },
        };
        await run(applyPendingWrites(tablet.db, [inboundPendingWrite(row, moment(asked))]));
        await expect(notesOn(tablet)).resolves.toStrictEqual(stays ? ["Bakery"] : []);
    });

    it("keeps a photo that a profile which stays still shows", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const home = await phoneOf(null);
        const show = async (on: Phone, note: string, imageUri: string) => {
            await log(on, note);
            await on.db.update(transactions).set({ imageUri }).where(eq(transactions.note, note));
        };
        await show(phone, "moved", "file:///photos/moved.jpg");
        await show(phone, "gone", "file:///photos/gone.jpg");
        await show(home, "moved", "file:///photos/moved.jpg");
        const removed: string[] = [];
        await eraseEverything(phone, {
            ...STORES,
            openKept: Effect.succeed([home.db]),
            removePhoto: (name) => removed.push(name),
        });
        expect(removed).toStrictEqual(["gone.jpg"]);
    });

    it("takes the photos of a ledger that is long gone, once it could read every one that stays", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const home = await phoneOf(null);
        await log(home, "shared");
        await home.db.update(transactions).set({ imageUri: "file:///photos/shared.jpg" });
        const files = new Map([
            ["orphan.jpg", Date.now()],
            ["shared.jpg", Date.now()],
        ]);
        const stores: ResidueStores = {
            ...STORES,
            listPhotos: () => [...files].map(([name, modifiedAt]) => ({ modifiedAt, name })),
            openKept: Effect.succeed([home.db]),
            removePhoto: (name) => files.delete(name),
        };
        pass(MINUTE);
        await eraseEverything(phone, {
            ...stores,
            openKept: Effect.fail(new EraseResidueError({ cause: "one ledger does not open" })),
        });
        expect([...files.keys()]).toStrictEqual(["orphan.jpg", "shared.jpg"]);
        pass(MINUTE);
        // Picked for an entry that is not saved yet.
        files.set("picked.jpg", Date.now());
        await run(clearResidue(phone.db, stores));
        expect([...files.keys()]).toStrictEqual(["shared.jpg", "picked.jpg"]);
    });

    it("sends back no name of a profile it took", async () => {
        const ana = await seedProUser(mockServer);
        const phone = await phoneOf(ana);
        const made = new Date();
        await phone.db.insert(profiles).values({ dateCreated: made, id: WORK, name: "Work", updatedAt: made });
        await sync(phone);
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        await sync(phone);
        const names = await mockServer.run(async (ctx) =>
            (await ctx.db.query("profiles").collect()).map(({ name }) => name)
        );
        expect(names).toStrictEqual([""]);
        expect((await phone.db.select().from(profiles)).map(({ name }) => name)).toStrictEqual([""]);
    });

    it("takes the name and the photo of a profile deleted before it", async () => {
        const phone: Phone = { ...(await phoneOf(null)), guestId: "guest-1" };
        const made = new Date();
        await phone.db.insert(profiles).values({
            dateCreated: made,
            deletedAt: made,
            id: WORK,
            imageUri: "file:///photos/work.jpg",
            name: "Work",
            updatedAt: made,
        });
        const removed: string[] = [];
        await eraseEverything(phone, { ...STORES, removePhoto: (name) => removed.push(name) });
        expect((await phone.db.select().from(profiles)).map(({ name }) => name)).toStrictEqual([""]);
        expect(removed).toStrictEqual(["work.jpg"]);
    });

    it("still owes the photos of an erase that came while the last one was clearing", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const withPhoto = async (imageUri: string) => {
            await log(phone, imageUri);
            await phone.db.update(transactions).set({ imageUri }).where(eq(transactions.note, imageUri));
        };
        await withPhoto("file:///photos/first.jpg");
        const removed: string[] = [];
        const down = { ...STORES, openKept: Effect.fail(new EraseResidueError({ cause: "closed" })) };
        const stores = { ...STORES, removePhoto: (name: string) => removed.push(name) };
        await eraseEverything(phone, {
            ...stores,
            openKept: Effect.promise(async () => {
                await withPhoto("file:///photos/second.jpg");
                await eraseEverything(phone, down);
                return [];
            }),
        });
        await run(clearResidue(phone.db, stores));
        expect([...new Set(removed)].sort()).toStrictEqual(["first.jpg", "second.jpg"]);
    });

    it("lets the ledger sync once it is empty, also while the chats can't be erased", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        await sync(phone);
        pass(MINUTE);
        await eraseEverything(phone);
        mockDown = "oriChats:removeAll";
        await settle(phone);
        await sync(phone);
        await expect(run(Meta.get(phone.db, "oriChatErasures"))).resolves.toHaveLength(1);
        mockDown = null;
        await settle(phone);
        await expect(run(Meta.get(phone.db, "oriChatErasures"))).resolves.toStrictEqual([]);
        expect(mockCalls.filter((call) => call === "dataErasure:erase")).toHaveLength(1);
    });

    it("stops waiting for an erase once the person asked for another", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        await sync(phone);
        pass(MINUTE);
        await eraseEverything(phone);
        let polls = 0;
        mockEmptied = () => {
            polls += 1;
            return null;
        };
        const first = settle(phone);
        await vi.waitUntil(() => polls > 0, 4000);
        pass(MINUTE);
        await eraseEverything(phone);
        mockEmptied = null;
        await Promise.all([first, settle(phone)]);
        await expect(run(Meta.get(phone.db, "oriChatErasures"))).resolves.toStrictEqual([]);
        expect(mockCalls.filter((call) => call === "dataErasure:erase")).toHaveLength(2);
    });

    it("goes on clearing the rest when the search index can't be emptied, and owes that", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const cleared: string[] = [];
        const refused = {
            ...STORES,
            clearExports: Effect.sync(() => {
                cleared.push("exports");
            }),
            clearSpotlight: Effect.fail(new EraseResidueError({ cause: "index down" })),
        };
        await expect(eraseEverything(phone, refused)).resolves.toBeFalsy();
        expect(cleared).toStrictEqual(["exports"]);
        await expect(run(Meta.get(phone.db, "eraseResidue"))).resolves.not.toBe(0);
        await run(clearResidue(phone.db, STORES));
        await expect(run(Meta.get(phone.db, "eraseResidue"))).resolves.toBe(0);
    });

    it("gives the starting categories to an untouched phone when the account never uploaded any", async () => {
        const ana = await seedAuthUser(mockServer);
        const phone = await phoneOf(ana);
        const atFirst = await categoriesOn(phone);
        // As accounts are today: starting categories nobody edited were never sent.
        await run(Meta.set(phone.db, "currency", "EUR"));
        const at = new Date();
        await phone.db.insert(categories).values({
            dateCreated: at,
            id: "custom",
            income: false,
            name: "Custom",
            sortOrder: 99,
            updatedAt: at,
        });
        await phone.db.delete(outbox).where(and(eq(outbox.tableName, "categories"), ne(outbox.localId, "custom")));
        await sync(phone);
        await run(setSyncEnabled(phone.db, false));
        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);

        pass(MINUTE);
        const fresh = await phoneOf(null);
        fresh.account = ana;
        mockPhone = fresh;
        await expect(run(reconcileAdoption({ accountId: ana.userId, db: fresh.db }))).resolves.toBe("settled");
        await sync(fresh);
        await expect(categoriesOn(fresh)).resolves.toStrictEqual(atFirst);
    });

    it("lets no schedule it took charge again, and leaves new and restored ones working", async () => {
        const month = 31 * 24 * 60 * MINUTE;
        const ana = await seedAuthUser(mockServer, { sessionMs: 6 * month });
        const phone = await phoneOf(ana);
        const tablet = await phoneOf(ana);
        const subscribe = async ({ db }: Phone, note: string, recurringType: number) => {
            const at = new Date();
            const id = crypto.randomUUID();
            const calendar = { date: at, day: at, month: at, updatedAt: at };
            await db.insert(transactions).values({
                ...calendar,
                amount: 9,
                id,
                income: false,
                note,
                onceRecurring: true,
                recurringAnchorDay: 28,
                recurringType,
            });
            await db.insert(transactions).values({
                ...calendar,
                amount: 1,
                currency: "USD",
                feeForId: id,
                feeRate: 0.1,
                id: crypto.randomUUID(),
                income: false,
                note: `${note} fee`,
            });
        };
        const charge = async ({ db }: Phone) => {
            const carriers = await db
                .select({ id: transactions.id })
                .from(transactions)
                .where(and(isNull(transactions.deletedAt), ne(transactions.recurringType, RECURRING_TYPE.none)));
            for (const { id } of carriers) {
                await run(backfillRecurring(db, id));
            }
        };
        await subscribe(phone, "gym", RECURRING_TYPE.monthly);
        await subscribe(phone, "coffee", RECURRING_TYPE.daily);
        await sync(phone);
        await sync(tablet);
        pass(month);
        await charge(tablet);
        await sync(tablet);
        await sync(phone);
        const backup = await run(buildArchive(phone.db, new Date()));

        pass(MINUTE);
        await eraseEverything(phone);
        await settle(phone);
        pass(month);
        await charge(tablet);
        pass(month);
        await charge(tablet);
        await subscribe(tablet, "piano", RECURRING_TYPE.monthly);
        await sync(tablet);
        await sync(phone);
        for (const device of [phone, tablet]) {
            await expect(notesOn(device)).resolves.toStrictEqual(["piano", "piano fee"]);
        }

        await run(restoreArchive(phone.db, backup));
        await sync(phone);
        await sync(tablet);
        const chargesOn = async (device: Phone, note: string) =>
            (await notesOn(device)).filter((other) => other === note).length;
        const restored = await chargesOn(tablet, "gym");
        expect(restored).toBeGreaterThan(0);
        pass(month);
        await charge(tablet);
        await sync(tablet);
        await sync(phone);
        for (const device of [phone, tablet]) {
            await expect(chargesOn(device, "gym")).resolves.toBeGreaterThan(restored);
            await expect(chargesOn(device, "piano")).resolves.toBe(2);
        }
    });
});
