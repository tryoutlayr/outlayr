import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import type { PullFn } from "@/data/sync-engine-core";
import { transactions } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";

let mockAnswering: () => void = () => undefined;
vi.mock("@/lib/cloud-sync", () => ({
    syncTransport: (): { pull: PullFn } => ({
        pull: () =>
            Effect.sync(() => {
                mockAnswering();
                return { cursor: 0, hasMore: false, rows: [] };
            }),
    }),
}));

import { adoptionEngine } from "./adoption-engine";
import { setCloudSession } from "./convex";

beforeEach(() => setCloudSession("account", "ana"));
afterEach(() => setCloudSession(null));

test("never fills a ledger with what another account answered", async () => {
    const db = transactionalDatabase();
    const now = new Date();
    await db
        .insert(transactions)
        .values({ amount: 5, date: now, day: now, id: "kept", income: false, month: now, updatedAt: now });
    mockAnswering = () => setCloudSession("account", "luis");

    const replaced = await Effect.runPromiseExit(
        adoptionEngine(db, "ana")?.replaceFromAccount("ana") ?? Effect.die("no engine")
    );

    expect(replaced._tag).toBe("Failure");
    await expect(db.select().from(transactions)).resolves.toHaveLength(1);
});
