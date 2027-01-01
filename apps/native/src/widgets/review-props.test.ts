import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";

import { buildReviewProps, loadReview, publishReview, reviewCopy } from "./review-props";
import type { ReviewPresses } from "./review-props";

const NOW = new Date("2026-06-11T12:00:00.000Z");

const entry = (id: string) => ({
    amount: 24.9,
    currency: "USD",
    date: NOW,
    day: NOW,
    id,
    income: false,
    month: NOW,
    note: id,
    unreviewed: true,
    updatedAt: NOW,
});

const seeded = async (...ids: string[]) => {
    const db = migratedDatabase({ foreignKeys: false });
    await db.insert(transactions).values(ids.map(entry));
    return db;
};

/** Reads hand out each of `reads` in turn, then the last one. */
const tileReading = (...reads: ReviewPresses[]) => {
    const published: ReviewPresses[] = [];
    let next = 0;
    return {
        published,
        tile: {
            getTimeline: async () => {
                const props = reads[Math.min(next, reads.length - 1)];
                next += 1;
                return props ? [{ props }] : [];
            },
            updateSnapshot: (props: ReviewPresses) => {
                published.push(props);
            },
        },
    };
};

const publish = (db: Database, tile: ReturnType<typeof tileReading>["tile"]) =>
    Effect.runPromise(publishReview(db, tile, buildReviewProps(db, NOW), NOW));

const waiting = async (db: Database) => (await Effect.runPromise(loadReview(db, DEVICE_ZONE))).rows.map(({ id }) => id);

describe("publishReview", () => {
    it("carries a press made while the snapshot was being built instead of erasing it", async () => {
        const db = await seeded("farmatodo", "ridery");
        const { published, tile } = tileReading(
            { batch: 1, carried: [], pressed: { batch: 1, ids: ["farmatodo/24.9"] } },
            { batch: 1, carried: [], pressed: { batch: 1, ids: ["farmatodo/24.9", "ridery/24.9"] } }
        );

        await publish(db, tile);

        await expect(waiting(db)).resolves.toStrictEqual(["ridery"]);
        expect(published).toMatchObject([{ batch: NOW.getTime(), carried: ["ridery/24.9"] }]);

        const [snapshot] = published;
        await publish(db, tileReading(...(snapshot ? [snapshot] : [])).tile);

        await expect(waiting(db)).resolves.toStrictEqual([]);
    });

    it("ignores a press from an older snapshot, so an entry the bank flags again is asked about again", async () => {
        const db = await seeded("farmatodo");
        const { tile } = tileReading({ batch: 1, carried: [], pressed: { batch: 1, ids: ["farmatodo/24.9"] } });
        await publish(db, tile);
        await db.update(transactions).set({ unreviewed: true }).where(eq(transactions.id, "farmatodo"));

        await publish(db, tileReading({ batch: 2, carried: [], pressed: { batch: 1, ids: ["farmatodo/24.9"] } }).tile);

        await expect(waiting(db)).resolves.toStrictEqual(["farmatodo"]);
    });

    it("leaves an entry to review when the bank corrected its amount after the press", async () => {
        const db = await seeded("farmatodo");
        await db.update(transactions).set({ amount: 29.9 }).where(eq(transactions.id, "farmatodo"));

        await publish(db, tileReading({ batch: 1, carried: [], pressed: { batch: 1, ids: ["farmatodo/24.9"] } }).tile);

        await expect(waiting(db)).resolves.toStrictEqual(["farmatodo"]);
    });
});

describe("reviewCopy", () => {
    it("holds no null, which crashes the app when iOS stores the snapshot", async () => {
        const db = await seeded("farmatodo");
        const props = await Effect.runPromise(buildReviewProps(db, NOW));

        expect(props.rows).toHaveLength(1);
        expect(JSON.stringify(props)).not.toContain("null");
    });

    it("offers held payments to Pro only, since Free cannot add them", async () => {
        const db = await seeded("farmatodo");
        const held = [{ amount: 5, category: null, date: NOW.getTime(), id: "w1", income: false, note: "Uber" }];
        const linkFor = async (access: "free" | "open") => {
            await Effect.runPromise(Meta.set(db, "autologAccess", access));
            const figures = await Effect.runPromise(loadReview(db, DEVICE_ZONE));
            return reviewCopy({ ...figures, held }, NOW, "en").counts[0]?.url;
        };

        await expect(linkFor("open")).resolves.toBe("outlayr://held");
        await expect(linkFor("free")).resolves.toBe("outlayr://paywall?trigger=autolog");
    });
});
