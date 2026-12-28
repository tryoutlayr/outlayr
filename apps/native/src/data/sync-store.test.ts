import * as Effect from "effect/Effect";
import { expect, test, vi } from "vite-plus/test";

vi.mock("expo-localization", () => ({ getCalendars: () => [{ timeZone: "Asia/Tokyo" }], getLocales: () => [] }));

vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => undefined,
}));

import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";
import { setCloudSession } from "@/lib/convex";
import { subscribeEraseCleanup } from "@/lib/erase-cleanup";
import { asCloudCall } from "@/lib/fake-cloud";
import * as JoinedProfiles from "@/lib/joined-profiles";

import { Meta } from "./app-meta-core";
import type { PullFn } from "./sync-engine-core";
import { enableSyncForAccount, outboxPendingCount, setSyncEnabled } from "./sync-outbox-core";
import * as SyncStore from "./sync-store";

const AT = new Date(1000);

async function addTransaction(db: Database, id: string): Promise<void> {
    await db.insert(transactions).values({
        amount: 10,
        date: AT,
        day: AT,
        id,
        income: false,
        month: AT,
        note: id,
        updatedAt: AT,
    });
}

const inbox = (onCall: () => void) => ({
    ack: asCloudCall(async () => {
        onCall();
        return null;
    }),
    inbox: asCloudCall(async () => {
        onCall();
        return [];
    }),
});

const syncWith = (db: Database, pull: PullFn, onPush: () => void = () => undefined) =>
    Effect.runPromise(
        SyncStore.make.pipe(
            Effect.flatMap((store) => store.sync(db)),
            Effect.provideService(SyncStore.SyncTransport, {
                pull,
                push: asCloudCall(async () => {
                    onPush();
                    return { accepted: 0, nextSeq: 1, skipped: 0 };
                }),
            }),
            Effect.provideService(
                SyncStore.InboxTransport,
                inbox(() => undefined)
            )
        )
    );

const emptyPull: PullFn = asCloudCall(async () => ({ cursor: 0, hasMore: false, rows: [] }));

function zoneRow(localId: string, value: string, seq: number) {
    return {
        deletedAt: null,
        deviceId: "peer",
        fields: { value },
        localId,
        seq,
        table: "appMeta" as const,
        updatedAt: seq,
    };
}

test("waits for the last page, even across a failed first pull, and preserves the owner's home", async () => {
    const db = migratedDatabase();
    await Effect.runPromise(Meta.set(db, "startingCategoriesSettled", true));
    await expect(syncWith(db, emptyPull)).resolves.toMatchObject({ caughtUp: false });
    expect(Meta.getSync(db, "homeTimeZone")).toBeNull();
    await Effect.runPromise(setSyncEnabled(db, true));
    await expect(
        syncWith(
            db,
            asCloudCall(async ({ cursor }: { cursor: number }) =>
                cursor === 0 ? { cursor: 1, hasMore: true, rows: [zoneRow("timeZone", "Europe/Madrid", 1)] } : null
            )
        )
    ).rejects.toMatchObject({ stage: "signedOut" });
    expect(Meta.getSync(db, "homeTimeZone")).toBeNull();

    await syncWith(
        db,
        asCloudCall(async () => ({
            cursor: 2,
            hasMore: false,
            rows: [zoneRow("homeTimeZone", "America/Caracas", 2)],
        }))
    );
    expect(Meta.getSync(db, "homeTimeZone")).toBe("America/Caracas");
    await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
});

test.each([
    { joined: false, legacy: "Europe/Madrid", expected: "Europe/Madrid" },
    { joined: false, legacy: null, expected: "Asia/Tokyo" },
    { joined: true, legacy: "Europe/Madrid", expected: "Europe/Madrid" },
    { joined: true, legacy: null, expected: null },
])(
    "seeds $expected after a complete pull with legacy=$legacy and joined=$joined",
    async ({ joined, legacy, expected }) => {
        const db = migratedDatabase();
        const membership = vi.spyOn(JoinedProfiles, "activeLedgerIsJoined").mockReturnValue(joined);
        try {
            await Effect.runPromise(setSyncEnabled(db, true));
            await Effect.runPromise(Meta.set(db, "startingCategoriesSettled", true));
            const pull: PullFn =
                legacy === null
                    ? emptyPull
                    : asCloudCall(async () => ({
                          cursor: 1,
                          hasMore: false,
                          rows: [zoneRow("timeZone", legacy, 1)],
                      }));
            await syncWith(db, pull);
            expect(Meta.getSync(db, "homeTimeZone")).toBe(expected);
            await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(expected === null ? 0 : 1);
        } finally {
            membership.mockRestore();
        }
    }
);

test("asks for the clean up of an erase it pulled, which the app may stay open through", async () => {
    const db = migratedDatabase();
    await Effect.runPromise(setSyncEnabled(db, true));
    let asked = 0;
    const stop = subscribeEraseCleanup(() => {
        asked += 1;
    });
    await syncWith(db, emptyPull);
    expect(asked).toBe(0);
    const erased = { at: 5, here: Effect.succeed(5) };
    await syncWith(
        db,
        asCloudCall(async () => ({ cursor: 0, erased, hasMore: false, rows: [] }))
    );
    stop();
    expect(asked).toBe(1);
});

test("fails a pass that throws as a SyncError, so the engine logs it and keeps listening", async () => {
    const db = migratedDatabase({ foreignKeys: false });
    await Effect.runPromise(Meta.set(db, "syncEnabled", true));
    const malformedPage = asCloudCall(
        async () => JSON.parse("{}") as { cursor: number; hasMore: boolean; rows: never[] }
    );
    const error = await Effect.runPromise(
        SyncStore.make.pipe(
            Effect.flatMap((store) => store.sync(db)),
            Effect.provideService(SyncStore.SyncTransport, {
                pull: malformedPage,
                push: asCloudCall(async () => ({ accepted: 0, nextSeq: 1, skipped: 0 })),
            }),
            Effect.flip
        )
    );
    expect(error).toMatchObject({ _tag: "SyncError", stage: "pass" });
    expect(error.cause).toBeInstanceOf(TypeError);
});

test("a signed-out pass sets the flag, keeps the queue, skips the inbox, and a clean stamp clears it", async () => {
    const db = migratedDatabase({ foreignKeys: false });
    await Effect.runPromise(setSyncEnabled(db, true));
    await addTransaction(db, "t1");
    let inboxCalls = 0;

    const error = await Effect.runPromise(
        SyncStore.make.pipe(
            Effect.flatMap((store) => store.sync(db)),
            Effect.provideService(SyncStore.SyncTransport, {
                pull: asCloudCall(async () => null),
                push: asCloudCall(async () => null),
            }),
            Effect.provideService(
                SyncStore.InboxTransport,
                inbox(() => {
                    inboxCalls += 1;
                })
            ),
            Effect.flip
        )
    );

    expect(error).toMatchObject({ _tag: "SyncError", stage: "signedOut" });
    await expect(Effect.runPromise(Meta.get(db, "syncSignedOut"))).resolves.toBe(true);
    await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    expect(inboxCalls).toBe(0);

    const store = await Effect.runPromise(
        SyncStore.make.pipe(
            Effect.provideService(SyncStore.SyncTransport, {
                pull: asCloudCall(async ({ cursor }: { cursor: number }) => ({ cursor, hasMore: false, rows: [] })),
                push: asCloudCall(async () => ({ accepted: 1, nextSeq: 2, skipped: 0 })),
            })
        )
    );

    await Effect.runPromise(
        store.sync(db).pipe(
            Effect.provideService(
                SyncStore.InboxTransport,
                inbox(() => {
                    inboxCalls += 1;
                })
            )
        )
    );
    expect(inboxCalls).toBe(1);
    await expect(Effect.runPromise(Meta.get(db, "syncSignedOut"))).resolves.toBe(true);

    await Effect.runPromise(store.stamp(db));
    await expect(Effect.runPromise(Meta.get(db, "syncSignedOut"))).resolves.toBe(false);
    await expect(Effect.runPromise(Meta.get(db, "syncedAt"))).resolves.not.toBeNull();
});

test.each(["account-b", null])("keeps the outbox when the session becomes %s while a push is out", async (next) => {
    const db = migratedDatabase();
    await Effect.runPromise(enableSyncForAccount(db, "account-a"));
    await addTransaction(db, "offline");
    setCloudSession("account", "account-a");

    const pass = syncWith(db, emptyPull, () => setCloudSession(next === null ? null : "account", next));

    await expect(pass).rejects.toMatchObject({ stage: "signedOut" });
    setCloudSession(null);
    await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
});
