import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it, test } from "vite-plus/test";

import type { Database } from "@/db/client";
import { migratedDatabase, transactionalDatabase } from "@/db/test-database";

import { Meta } from "./app-meta-core";
import type { BoolSettingKey } from "./app-meta-registry";
import { noteDeviceZone, remoteEnrichmentOn, seedClockPreference, setHomeTimeZone } from "./settings-core";

const makeDb = migratedDatabase;

describe("the 12/24-hour clock", () => {
    let db: Database;
    beforeEach(() => {
        db = makeDb();
    });

    it("never overrules a stored choice, not even a stored false", async () => {
        await Effect.runPromise(Meta.set(db, "use24HourClock", false));
        await Effect.runPromise(seedClockPreference(db, true));
        await expect(Effect.runPromise(Meta.get(db, "use24HourClock"))).resolves.toBe(false);
    });
});

describe("the device time zone", () => {
    it("reports only changes on this phone and never mirrors them over a pulled zone", async () => {
        const db = makeDb();
        const note = (zone: string | null) => Effect.runPromise(noteDeviceZone(db, zone));
        await expect(note("America/Caracas")).resolves.toBe(false);
        expect(Meta.getSync(db, "timeZone")).toBeNull();
        await Effect.runPromise(Meta.set(db, "timeZone", "Pacific/Niue"));

        await expect(note("America/Caracas")).resolves.toBe(false);
        await expect(note(null)).resolves.toBe(false);
        await expect(note("Europe/Madrid")).resolves.toBe(true);
        expect(Meta.getSync(db, "timeZoneMirrored")).toBe("Europe/Madrid");
        expect(Meta.getSync(db, "timeZone")).toBe("Pacific/Niue");
    });
});

test("rolls back a home change if its completed filing stamp cannot be cleared", async () => {
    const db = transactionalDatabase();
    await Effect.runPromise(Meta.set(db, "homeTimeZone", "America/Caracas"));
    await Effect.runPromise(Meta.set(db, "dayZone", "America/Caracas"));
    db.run(sql`CREATE TRIGGER block_clear BEFORE DELETE ON appMeta WHEN OLD.key = 'dayZone'
        BEGIN SELECT RAISE(ABORT, 'busy'); END`);
    await expect(Effect.runPromise(setHomeTimeZone(db, "Europe/Madrid"))).rejects.toThrow();
    expect(Meta.getSync(db, "homeTimeZone")).toBe("America/Caracas");
});

describe("remoteEnrichmentOn", () => {
    it.each([
        [["aiEnrichment"], false],
        [["aiConsentV2"], false],
        [["aiConsentV2", "aiEnrichment"], true],
    ] as const)("with %j on, sends merchant names to an AI provider: %p", (keys, allowed) => {
        const on = new Set<BoolSettingKey>(keys);
        expect(remoteEnrichmentOn((key) => on.has(key))).toBe(allowed);
    });
});
