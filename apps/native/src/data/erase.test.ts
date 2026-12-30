import { isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { migratedDatabase, testDatabase } from "@/db/test-database";
import { sqliteWithTables } from "@/db/test-tables";

import { eraseData } from "./erase";
import type { EraseStores } from "./erase";
import { clearErasedPhotos, EraseResidueError } from "./erased-traces";

/** Missing `transfers`, so the ledger write throws part-way through. */
const makeUnwritableDb = (): Database => testDatabase(sqliteWithTables("transactions"));

const AUTHORED = new Date("2026-03-04T10:00:00.000Z");

const ENTRY = {
    amount: 12.4,
    date: AUTHORED,
    day: AUTHORED,
    id: "tx-1",
    imageUri: "file:///photos/tx-1.jpg",
    income: false,
    month: AUTHORED,
    note: "Flat white",
    updatedAt: AUTHORED,
};

const seed = (db: Database) => db.insert(transactions).values(ENTRY);

const down = new EraseResidueError({ cause: "busy" });

function storesOf(refused: "photos" | "spotlight" | null = null) {
    const calls: string[] = [];
    const stores: EraseStores = {
        clearSpotlight: Effect.suspend(() => {
            calls.push("spotlight");
            return refused === "spotlight" ? Effect.fail(down) : Effect.void;
        }),
        openKept: Effect.succeed([]),
        removePhoto(name) {
            calls.push(name);
            if (refused === "photos") {
                throw down;
            }
        },
    };
    return { calls, stores };
}

const liveTransactions = (db: Database) => db.select().from(transactions).where(isNull(transactions.deletedAt));

describe("eraseData", () => {
    let db: Database;
    beforeEach(async () => {
        db = migratedDatabase();
        await seed(db);
    });

    it.each(["transactions", "everything"] as const)(
        "clears the photos and Spotlight when it erases %s",
        async (scope) => {
            const { calls, stores } = storesOf();
            await Effect.runPromise(eraseData(db, scope, stores));
            expect(calls).toStrictEqual(["tx-1.jpg", "spotlight"]);
            await expect(liveTransactions(db)).resolves.toHaveLength(0);
        }
    );

    // A Spotlight index nobody cleared keeps erased notes and amounts answering device-wide search, so it must
    // survive the photo step's failure. The rejection is the screen's only signal that the erase was partial.
    it("still clears Spotlight when a photo refuses to go, says so, and owes the photo", async () => {
        const { calls, stores } = storesOf("photos");
        await expect(Effect.runPromise(eraseData(db, "transactions", stores))).rejects.toThrow();
        expect(calls).toStrictEqual(["tx-1.jpg", "spotlight"]);
        await expect(liveTransactions(db)).resolves.toHaveLength(0);

        const later = storesOf();
        await Effect.runPromise(clearErasedPhotos(db, later.stores));
        expect(later.calls).toStrictEqual(["tx-1.jpg"]);
    });

    it("reports a Spotlight step that failed on its own", async () => {
        const { stores } = storesOf("spotlight");
        await expect(Effect.runPromise(eraseData(db, "transactions", stores))).rejects.toThrow();
    });

    // Every profile writes photos into the same directory, and an entry in Recently Deleted can still come back.
    it("leaves the photo of another profile and of a deleted entry", async () => {
        const other = migratedDatabase();
        await seed(other);
        await db.insert(transactions).values({
            ...ENTRY,
            deletedAt: AUTHORED,
            id: "tx-2",
            imageUri: "file:///photos/tx-2.jpg",
        });
        const { calls, stores } = storesOf();
        await Effect.runPromise(eraseData(db, "transactions", { ...stores, openKept: Effect.succeed([other]) }));
        expect(calls).toStrictEqual(["spotlight"]);
    });

    // Both stores still describe rows the user has, so clearing either would
    // delete a photo and un-index a transaction that was never erased.
    it("touches neither store when the ledger write fails", async () => {
        const unwritable = makeUnwritableDb();
        await seed(unwritable);
        const { calls, stores } = storesOf();

        // `toMatchObject`, not `.rejects.toThrow()`: the rejection is a native-addon `SqliteError` from
        // another Jest realm, so `instanceof Error` fails and `toThrow()` reports "did not throw".
        await expect(Effect.runPromise(eraseData(unwritable, "transactions", stores))).rejects.toMatchObject({
            message: expect.any(String),
        });

        expect(calls).toStrictEqual([]);
    });
});
