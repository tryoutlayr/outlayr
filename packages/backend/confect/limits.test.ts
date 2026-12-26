/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { purgeUserBatch } from "./lib/account";
import { FREE_CAPTURE_CONFIG } from "./lib/captures";
import { perUserBurst } from "./lib/limits";
import { runEdge } from "./lib/runEdge";
import { reader } from "./limits";
import { rateLimiter } from "./receiptScan";
import { authenticatedAs, grantPro, modules, revokePro, seedAuthUser } from "./test.helpers";

function harness() {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    return t;
}

describe("limits.mine", () => {
    it("is null for a signed-out caller", async () => {
        await expect(harness().query(api.limits.mine, {})).resolves.toBeNull();
    });

    it("a free account reads the free pool and bursts, and what it spent", async () => {
        const t = harness();
        const asUser = authenticatedAs(t, await seedAuthUser(t));
        const key = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        const config = await runEdge(perUserBurst("receiptScan", false));
        await t.run((ctx) => rateLimiter.limit(ctx, "receiptScanPerUser", { config, count: 3, key }));

        const limits = await asUser.query(api.limits.mine, {});

        expect(limits).toMatchObject({
            captures: { capacity: FREE_CAPTURES, kind: "fixed window", value: FREE_CAPTURES },
            csvImport: null,
            pro: false,
            receiptScan: { capacity: 10, kind: "token bucket", value: 7 },
        });
    });

    it("a free account's captures left count what its window already spent", async () => {
        const t = harness();
        const asUser = authenticatedAs(t, await seedAuthUser(t));
        const key = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", { config: { ...FREE_CAPTURE_CONFIG, start: Date.now() }, count: 5, key })
        );

        const limits = await asUser.query(api.limits.mine, {});

        expect(limits?.captures).toMatchObject({
            capacity: FREE_CAPTURES,
            rate: FREE_CAPTURES,
            value: FREE_CAPTURES - 5,
        });
    });

    it("a Pro account reads the wider bursts", async () => {
        const t = harness();
        const identity = await seedAuthUser(t);
        await grantPro(t, identity);

        const limits = await authenticatedAs(t, identity).query(api.limits.mine, {});

        expect(limits).toMatchObject({
            captures: { capacity: 500, value: 500 },
            csvImport: { capacity: 10 },
            pro: true,
            receiptScan: { capacity: 50 },
            voiceEntry: { capacity: 60 },
        });
    });
});

describe("monthly automatic entries", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    async function account(at: string, zone?: string) {
        vi.useFakeTimers();
        vi.setSystemTime(Date.parse(at));
        const t = harness();
        const user = await seedAuthUser(t);
        const client = authenticatedAs(t, user);
        const accountId = user.userId;
        const sync = (ids: string[], filedAt = Date.now(), legacy?: { at: number; used: number }) =>
            client.mutation(api.limits.syncAutomaticEntries, {
                accountId,
                legacy,
                operations: ids.map((id) => ({ filedAt, id })),
            });
        const zoneId = await t.run(({ db }) =>
            db.insert("appMeta", {
                deviceId: "device",
                key: "homeTimeZone",
                seq: 1,
                updatedAt: Date.now(),
                userId: accountId,
                value: zone ?? null,
            })
        );
        const changeZone = (value: string) => t.run(({ db }) => db.patch(zoneId, { value }));
        return { accountId, changeZone, client, sync, t, user };
    }

    it("aligns both snapshots with the ledger's first of the month across DST", async () => {
        const { client, sync } = await account("2026-03-15T00:00:00Z", "America/New_York");
        const startsAt = Date.parse("2026-03-01T05:00:00Z");
        const resetsAt = Date.parse("2026-04-01T04:00:00Z");
        await sync(["income"]);
        await expect(client.query(api.limits.mine, {})).resolves.toMatchObject({
            automaticEntries: { resetsAt, startsAt, timeZone: "America/New_York", used: 1 },
            captures: { kind: "fixed window", period: resetsAt - startsAt, ts: startsAt, value: FREE_CAPTURES - 1 },
        });
        vi.setSystemTime(resetsAt - 1);
        await expect(sync([])).resolves.toMatchObject({ used: 1 });
        vi.setSystemTime(resetsAt);
        await expect(client.query(api.limits.mine, {})).resolves.toMatchObject({
            automaticEntries: { startsAt: resetsAt, used: 0 },
            captures: { value: FREE_CAPTURES },
        });
    });

    it("does not reopen March when a traveler moves from UTC+14 to UTC-11 on the first", async () => {
        const { changeZone, sync } = await account("2026-03-31T09:55:00Z", "Pacific/Kiritimati");
        const march = await sync(["before"]);
        await changeZone("Pacific/Pago_Pago");
        await expect(sync([])).resolves.toStrictEqual(march);
        vi.setSystemTime(Date.parse("2026-03-31T10:00:00Z"));
        const april = await sync(["after"]);
        expect(april).toStrictEqual({
            resetsAt: Date.parse("2026-05-01T11:00:00Z"),
            startsAt: march.resetsAt,
            timeZone: "Pacific/Pago_Pago",
            used: 1,
        });
        vi.setSystemTime(Date.parse("2026-04-01T11:00:01Z"));
        await expect(sync(["before", "after"])).resolves.toStrictEqual(april);
    });

    it("unions offline batches even over the cap and rejects a stale queue after an account change", async () => {
        const { accountId, client, sync, t } = await account("2026-02-26T12:00:00Z", "Invalid/Zone");
        const alerts = Array.from({ length: 12 }, (_, i) => String(i));
        await Promise.all([sync(alerts.slice(0, 8)), sync(alerts.slice(4))]);
        await expect(sync(["0", "0"])).resolves.toMatchObject({ timeZone: "UTC", used: 12 });
        await expect(client.query(api.limits.mine, {})).resolves.toMatchObject({ captures: { value: 0 } });
        const other = authenticatedAs(t, await seedAuthUser(t));
        await expect(
            other.mutation(api.limits.syncAutomaticEntries, {
                accountId,
                operations: [{ filedAt: Date.now(), id: "new" }],
            })
        ).rejects.toThrow("Account mismatch");
        await expect(other.query(api.limits.mine, { accountId })).resolves.toBeNull();
        await expect(other.query(api.limits.mine, {})).resolves.toMatchObject({ automaticEntries: { used: 0 } });
        await expect(sync([])).resolves.toMatchObject({ used: 12 });
    });

    it("keeps the legacy maximum separate from identified alert usage", async () => {
        const { client, sync, t } = await account("2026-03-15T12:00:00Z");
        const key = await client.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", { config: { ...FREE_CAPTURE_CONFIG, start: Date.now() }, count: 4, key })
        );
        const at = Date.now();
        await expect(sync(["alert"], at, { at, used: 2 })).resolves.toMatchObject({ used: 5 });
        await expect(sync(["alert", "another"], at, { at, used: 6 })).resolves.toMatchObject({ used: 8 });
        await expect(sync([], at, { at, used: 6 })).resolves.toMatchObject({ used: 8 });
    });

    it("does not bill scans twice when the backend ships weeks before the phone update", async () => {
        const { client, sync } = await account("2026-03-02T12:00:00Z");
        for (const attemptId of ["old1", "old2", "old3"]) {
            await client.mutation(internal.receiptScan.admit, { attemptId });
            await client.mutation(internal.limits.settle, { attemptId, confirmed: true });
        }
        vi.setSystemTime(Date.parse("2026-03-23T12:00:00Z"));
        const at = Date.now();
        await expect(sync(["new"], at, { at, used: 3 })).resolves.toMatchObject({ used: 4 });
        await expect(sync([], at, { at, used: 5 })).resolves.toMatchObject({ used: 6 });
    });

    it("forgives an ambiguous rolling bucket and ignores last month's delayed filings", async () => {
        const { client, sync, t } = await account("2026-03-02T12:00:00Z");
        const at = Date.parse("2026-02-28T23:59:59Z");
        const key = await client.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", { config: { ...FREE_CAPTURE_CONFIG, start: at }, count: 4, key })
        );
        await expect(sync(["late"], at, { at, used: 3 })).resolves.toMatchObject({ used: 0 });
        await expect(sync(["late", "current"])).resolves.toMatchObject({ used: 1 });
    });

    it("accepts delayed Free alerts on Pro and never bills Pro AI after a lapse", async () => {
        const { client, sync, t, user } = await account("2026-03-10T12:00:00Z");
        const filedAt = Date.now();
        await grantPro(t, user);
        await expect(sync(["offline"], filedAt)).resolves.toMatchObject({ used: 1 });
        await expect(client.mutation(internal.receiptScan.admit, { attemptId: "pro" })).resolves.toBe("ok");
        await revokePro(t, user);
        await client.mutation(internal.limits.settle, { attemptId: "pro", confirmed: true });
        await expect(client.query(api.limits.mine, {})).resolves.toMatchObject({
            automaticEntries: { used: 1 },
            captures: { value: FREE_CAPTURES - 1 },
            pro: false,
        });
    });

    it("admits only one last slot, even when a failed retry races a successful draft", async () => {
        const { client, sync } = await account("2026-04-15T12:00:00Z");
        await sync([], Date.now(), { at: Date.now(), used: FREE_CAPTURES - 1 });
        const admit = (attemptId: string, captureId: string) =>
            client.mutation(internal.receiptScan.admit, { attemptId, captureId });
        const settle = (attemptId: string, confirmed: boolean) =>
            client.mutation(internal.limits.settle, { attemptId, confirmed });
        const competing = await Promise.all([admit("a", "one"), admit("b", "two")]);
        expect(competing.toSorted()).toStrictEqual(["notEntitled", "ok"]);
        const [first, captureId] = competing[0] === "ok" ? (["a", "one"] as const) : (["b", "two"] as const);
        await expect(admit("retry", captureId)).resolves.toBe("ok");
        await settle(first, false);
        await expect(admit("third", "other")).resolves.toBe("notEntitled");
        await expect(sync([])).resolves.toMatchObject({ used: FREE_CAPTURES - 1 });
        await settle("retry", true);
        await expect(admit("again", captureId)).resolves.toBe("ok");
        await settle("again", true);
        await expect(sync([])).resolves.toMatchObject({ used: FREE_CAPTURES });
        await expect(admit("next", "different")).resolves.toBe("notEntitled");
        vi.setSystemTime(Date.now() + 2 * 3_600_000);
        await expect(admit("recycled", captureId)).resolves.toBe("rateLimited");
    });

    it("expires abandoned slots and only forgets a confirmed ID after the retry period", async () => {
        const { client, sync, t } = await account("2026-03-31T12:00:00Z");
        const { resetsAt } = await sync([], Date.now(), { at: Date.now(), used: FREE_CAPTURES - 1 });
        const admit = (attemptId: string) =>
            client.mutation(internal.receiptScan.admit, { attemptId, captureId: attemptId });
        await expect(admit("abandoned")).resolves.toBe("ok");
        await expect(admit("retry")).resolves.toBe("notEntitled");
        vi.setSystemTime(Date.now() + 2 * 3_600_000);
        await expect(admit("retry")).resolves.toBe("ok");
        await client.mutation(internal.limits.settle, { attemptId: "retry", confirmed: true });
        vi.setSystemTime(resetsAt + 1);
        await t.mutation(internal.limits.prune, {});
        await expect(admit("retry")).resolves.toBe("rateLimited");
        await client.mutation(internal.limits.settle, { attemptId: "retry", confirmed: true });
        await expect(sync([])).resolves.toMatchObject({ used: 0 });
        vi.setSystemTime(resetsAt + 7 * 86_400_000);
        await t.mutation(internal.limits.prune, {});
        await expect(t.run(({ db }) => db.query("captureOperations").first())).resolves.toBeNull();
        await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
    });

    it("purges the account's month, reservations and IDs without affecting another account", async () => {
        const { accountId, client, sync, t } = await account("2026-06-12T12:00:00Z");
        await sync(["shared-id"]);
        await client.mutation(internal.receiptScan.admit, { attemptId: "pending" });
        const other = await seedAuthUser(t);
        await authenticatedAs(t, other).mutation(api.limits.syncAutomaticEntries, {
            accountId: other.userId,
            operations: [{ filedAt: Date.now(), id: "shared-id" }],
        });
        let done = false;
        while (!done) {
            ({ done } = await t.run((ctx) => runEdge(purgeUserBatch(ctx, accountId))));
        }
        await client.mutation(internal.limits.settle, { attemptId: "pending", confirmed: true });
        for (const table of ["captureMonths", "captureOperations", "captureReservations"] as const) {
            const rows = await t.run(({ db }) => db.query(table).collect());
            expect(rows.map(({ userId }) => userId)).toStrictEqual(
                table === "captureReservations" ? [] : [other.userId]
            );
        }
    });
});
