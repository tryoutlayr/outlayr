import type { FunctionReference } from "convex/server";
import { getFunctionName, makeFunctionReference } from "convex/server";
import { eq, isNull } from "drizzle-orm";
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
}

let mockPhone: Phone;
let mockServer: ReturnType<typeof syncHarness>;
let mockProfile: string | undefined;
let mockCalls: string[] = [];

const mockUserId = () => mockPhone.account?.userId ?? mockPhone.guestId ?? null;
const mockCall = (reference: FunctionReference<"mutation" | "query"> | string, args: Record<string, unknown>) =>
    asCloudCall(async () => {
        const name = typeof reference === "string" ? reference : getFunctionName(reference);
        const { account, online } = mockPhone;
        if (!online) {
            throw new Error("offline");
        }
        mockCalls.push(name);
        // The server treats a guest as nobody everywhere but in Ori.
        if (account === null) {
            return name === "oriChats:serverTime" ? Date.now() : true;
        }
        const as = authenticatedAs(mockServer, account);
        return name.startsWith("sync:pullSince")
            ? as.query(makeFunctionReference<"query">(name), args)
            : as.mutation(makeFunctionReference<"mutation">(name), args);
    })();

vi.mock("expo-notifications", () => ({}));
vi.mock("@/lib/photo-storage", () => ({ photoFiles: {} }));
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
import { completeAdoption } from "@/data/ledger-adoption";
import { runSync } from "@/data/sync-engine-core";
import { enqueueAllForSync, setSyncEnabled } from "@/data/sync-outbox-core";
import { seedAfterErase } from "@/data/whole-erase";
import type { Database } from "@/db/client";
import { accounts, categories, profiles, transactions } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { choiceActions } from "@/domain/ledger-adoption";
import { adoptionEngine } from "@/lib/adoption-engine";
import { syncTransport } from "@/lib/cloud-sync";
import { appRuntime } from "@/lib/runtime";
import { subscribeSyncNudge } from "@/lib/sync-nudge";

import { api } from "../../../../packages/backend/convex/_generated/api";
import { eraseEverythingCommand } from "./lifecycle-commands";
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
    await run(seedAfterErase(phone.db, "en"));
    await run(runSync(phone.db, syncTransport()));
}

async function settle(phone: Phone) {
    mockPhone = phone;
    await run(settleErasures(phone.db));
}

const STORES: ResidueStores = {
    clearCalculator: Effect.void,
    clearSpotlight: () => Effect.void,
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
        await run(completeAdoption(guest.db, adoptionEngine(guest.db), choiceActions("merge"), ana.userId));
        await sync(signedIn);
        await sync(phone);

        for (const device of [phone, signedIn]) {
            await expect(notesOn(device)).resolves.toStrictEqual(["backed up", "guest's"]);
        }
    });

    it("goes on clearing the files after the app closed on it, and leaves one a new entry has", async () => {
        const phone = await phoneOf(await seedAuthUser(mockServer));
        const withPhoto = async (note: string, imageUri: string) => {
            await log(phone, note);
            await phone.db.update(transactions).set({ imageUri }).where(eq(transactions.note, note));
        };
        await withPhoto("old", "file:///photos/old.jpg");
        await withPhoto("copied", "file:///photos/both.jpg");
        const closed = { ...STORES, clearCalculator: Effect.fail(new EraseResidueError({ cause: "closed" })) };
        await expect(eraseEverything(phone, closed)).resolves.toBeFalsy();
        await expect(notesOn(phone)).resolves.toStrictEqual([]);
        await withPhoto("new", "file:///photos/both.jpg");

        const removed: string[] = [];
        const stores = { ...STORES, removePhoto: (name: string) => removed.push(name) };
        await run(clearResidue(phone.db, stores));
        await run(clearResidue(phone.db, stores));
        expect(removed).toStrictEqual(["old.jpg"]);
    });
});
