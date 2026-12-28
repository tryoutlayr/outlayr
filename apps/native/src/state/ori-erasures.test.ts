import type { api } from "@outlayr/backend/convex/_generated/api";
import { getFunctionName } from "convex/server";
import type { FunctionArgs, FunctionReference } from "convex/server";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { recordOutcomes } from "@/data/ori-outcomes-core";
import type { Database } from "@/db/client";
import { oriOutcomes } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { openOriChat } from "@/screens/ori-chats/open-chat";

import { askErasure, settleErasures, whoErases } from "./ori-erasures";
import { settleOutcomes } from "./ori-outcomes";
import { leaveUnsent, leftChat, unsentEra } from "./ori-unsent";

type Removal = FunctionArgs<typeof api.oriChats.removeAll>;

let mockRegistry: Database;
vi.mock("@/data/profile-ledger-files", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/profile-ledger-files")>()),
    profileLedgerIds: () => [],
}));
vi.mock("@/data/profile-registry", () => ({ profileRegistry: () => mockRegistry }));
vi.mock("@/lib/auth-client", () => ({
    authClient: { getSession: () => mockGetSession() },
    storedCookie: () => mockSession.cookie,
}));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudMutation: (mutation: FunctionReference<"mutation">, args: Removal) =>
        ({
            "dataErasure:erase": Effect.suspend(() => Effect.succeed(args.before)),
            "oriChats:serverTime": Clock.currentTimeMillis.pipe(Effect.map((now) => now + SKEW)),
        })[getFunctionName(mutation)] ?? Effect.try(() => mockRemoveAll(args)),
    cloudQuery: () => Effect.succeed([]),
    connectedUserId: () => mockSession.userId,
    isCloudAccount: () => !mockSession.guest,
    reachableUserId: () => (mockSession.online ? mockSession.userId : null),
}));

const mockGetSession = vi.fn<() => Promise<{ data: { user: { id: string } } | null; error: Error | null }>>();
const mockSession = { cookie: "session", guest: false, online: false, userId: "ana" };
const mockRemoveAll = vi.fn<(removal: Removal) => boolean>();

const run = Effect.runPromise;
const NOW = Date.UTC(2026, 11, 28, 15);
const HOUR = 3_600_000;
/** This phone runs three hours slow. */
const SKEW = 3 * HOUR;

const ANA = { isAccount: true, userId: "ana" };
const NOBODY = { accountId: null, billingId: null };

const waiting = () => run(Meta.get(mockRegistry, "oriChatErasures"));
const kept = (db: Database) =>
    db
        .select()
        .from(oriOutcomes)
        .all()
        .map(({ threadId }) => threadId);
const save = (db: Database, threadId: string) =>
    run(recordOutcomes(db, { threadId, userId: "ana" }, [{ changeId: "change-1", outcome: "saved", rowIds: ["r"] }]));

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    mockRegistry = transactionalDatabase();
    Object.assign(mockSession, { cookie: "session", guest: false, online: false, userId: "ana" });
    mockRemoveAll.mockReset().mockReturnValue(true);
});

afterEach(() => {
    openOriChat.reset();
    vi.useRealTimers();
});

describe("erasing the chats with Ori", () => {
    it("asked offline, goes out later for the moment it was asked, and keeps what was saved since", async () => {
        const db = transactionalDatabase();
        await save(db, "old");
        await run(askErasure(ANA));
        await run(settleErasures(db));
        expect(mockRemoveAll).not.toHaveBeenCalled();
        expect(kept(db)).toStrictEqual(["old"]);

        vi.setSystemTime(NOW + 5 * HOUR);
        await save(db, "new");
        mockSession.online = true;
        await run(settleErasures(db));

        expect(mockRemoveAll.mock.calls).toStrictEqual([[{ before: NOW + SKEW, guestId: undefined, userId: "ana" }]]);
        expect(kept(db)).toStrictEqual(["new"]);
        await expect(waiting()).resolves.toStrictEqual([]);
    });

    it("keeps what says a change was saved until the server has no chat left, and asks for the same moment", async () => {
        vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout"] });
        const db = transactionalDatabase();
        await save(db, "old");
        await run(askErasure(ANA));
        mockSession.online = true;
        mockRemoveAll.mockImplementationOnce(() => {
            throw new Error("server down");
        });
        await run(settleErasures(db));
        expect(kept(db)).toStrictEqual(["old"]);

        vi.setSystemTime(NOW + HOUR);
        await run(settleErasures(db));
        expect(new Set(mockRemoveAll.mock.calls.map(([{ before }]) => before))).toStrictEqual(new Set([NOW + SKEW]));
        expect(kept(db)).toStrictEqual([]);
        // The retry of the first one, which finds nothing left to do.
        await vi.runAllTimersAsync();
    });

    it("asks again by itself while the server fails, waiting longer each time", async () => {
        vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout"] });
        const db = transactionalDatabase();
        await run(askErasure(ANA));
        mockSession.online = true;
        mockRemoveAll.mockImplementation(() => {
            throw new Error("server down");
        });
        const first = run(settleErasures(db));
        await vi.advanceTimersByTimeAsync(0);
        await first;
        for (let second = 0; second < 20; second += 1) {
            await vi.advanceTimersByTimeAsync(1000);
        }
        expect(mockRemoveAll).toHaveBeenCalledTimes(3);
        mockRemoveAll.mockReturnValue(true);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(new Set(mockRemoveAll.mock.calls.map(([{ before }]) => before))).toStrictEqual(new Set([NOW + SKEW]));
        await expect(waiting()).resolves.toStrictEqual([]);
    });

    it("drops what Ori saved in Personal too when another profile is open", async () => {
        const profile = transactionalDatabase();
        await save(mockRegistry, "in Personal");
        await save(profile, "in the profile");
        await run(askErasure(ANA));
        mockSession.online = true;
        await run(settleErasures(profile));
        expect([...kept(mockRegistry), ...kept(profile)]).toStrictEqual([]);
    });

    it("never erases the chats of someone else who signs in on this phone, and waits for who asked", async () => {
        const db = transactionalDatabase();
        await run(askErasure(ANA));
        Object.assign(mockSession, { online: true, userId: "luis" });
        await run(settleOutcomes(db));
        expect(mockRemoveAll).not.toHaveBeenCalled();

        mockSession.userId = "ana";
        await run(settleOutcomes(db));
        expect(mockRemoveAll).toHaveBeenCalledOnce();
    });

    it("asked by a guest, goes out as the account they sign in to, for that guest's chats only", async () => {
        const db = transactionalDatabase();
        Object.assign(mockSession, { guest: true, userId: "guest-1" });
        await run(settleOutcomes(db));
        await run(askErasure({ isAccount: false, userId: "guest-1" }));
        Object.assign(mockSession, { guest: false, online: true, userId: "ana" });
        await run(settleOutcomes(db));

        expect(mockRemoveAll.mock.calls).toStrictEqual([[{ before: NOW + SKEW, guestId: "guest-1", userId: "ana" }]]);
    });

    it("leaves no unsent words to open an erased chat again, not even from the chat on screen", async () => {
        const words = [{ id: "u1", photo: null, take: null, text: "twenty at Netflix" }];
        leaveUnsent({ threadId: "left", userId: "ana" }, words, { at: null, since: unsentEra() });
        openOriChat.show("open");
        await run(askErasure(ANA));
        leaveUnsent({ threadId: "open", userId: "ana" }, words, { at: null, since: unsentEra() });

        expect(openOriChat.get()).toStrictEqual({ kind: "new" });
        expect(leftChat("ana")).toBeUndefined();
    });

    it("before the session is restored, erases for who the server says it is, or not at all", async () => {
        const db = transactionalDatabase();
        await run(Meta.set(db, "ledgerAdoption", "ana"));
        mockGetSession.mockResolvedValueOnce({ data: { user: { id: "luis" } }, error: null });
        await expect(run(whoErases(db, NOBODY))).resolves.toStrictEqual({ isAccount: true, userId: "luis" });

        mockGetSession.mockResolvedValueOnce({ data: null, error: new Error("offline") });
        await expect(run(Effect.flip(whoErases(db, NOBODY)))).resolves.toMatchObject({ _tag: "SessionUnknown" });
    });

    it("signed out, erases for the account the ledger belongs to", async () => {
        const db = transactionalDatabase();
        await run(Meta.set(db, "ledgerAdoption", "ana"));
        mockSession.cookie = "";
        await expect(run(whoErases(db, NOBODY))).resolves.toStrictEqual(ANA);
    });
});
