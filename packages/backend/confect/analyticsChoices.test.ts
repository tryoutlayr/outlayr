/// <reference types="vite/client" />

import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, seedAuthUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

async function setup() {
    vi.useFakeTimers();
    vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
    const reports: unknown[] = [];
    vi.stubGlobal("fetch", async (_input: URL, init: RequestInit) => {
        reports.push(JSON.parse(String(init.body)));
        return Response.json({ status: 1 });
    });
    const t = convexTest(schema, modules);
    revenuecatTest.register(t);
    const identity = await seedAuthUser(t);
    const account = authenticatedAs(t, identity);
    const set = (deviceId: string, share: boolean, profileId = "home") =>
        account.mutation(api.analyticsChoices.set, { deviceId, profileId, share });
    const clear = (deviceId: string) => account.mutation(api.analyticsChoices.clear, { deviceId });
    const drain = () => t.finishAllScheduledFunctions(vi.runAllTimers);
    return { account, clear, drain, reports, set, t, userId: identity.userId };
}

test("a free account gets its first plan without a purchase or store sync, once per consent transition", async () => {
    const { drain, reports, set, userId } = await setup();
    await set("phone", true);
    await drain();
    await set("phone", true);
    await set("tablet", true);
    await drain();

    expect(reports).toMatchObject([{ distinct_id: userId, event: "$set", properties: { $set: { plan: "free" } } }]);
});

test("reports only after the last holdout opts in or signs out and a consenting device remains", async () => {
    const { clear, drain, reports, set } = await setup();
    await set("phone", true);
    await set("tablet", false);
    await set("tablet", false, "work");
    await set("tablet", true);
    await drain();
    expect(reports).toStrictEqual([]);

    await set("tablet", true, "work");
    await drain();
    await set("tablet", false);
    await clear("tablet");
    await drain();
    expect(reports).toMatchObject([
        { properties: { $set: { plan: "free" } } },
        { properties: { $set: { plan: "free" } } },
    ]);
});

test("signing out the only device cancels a pending plan report", async () => {
    const { clear, drain, reports, set } = await setup();
    await set("phone", true);
    await clear("phone");
    await drain();
    expect(reports).toStrictEqual([]);
});

test("deletion suppresses a queued plan and assistant identity before the consent rows are purged", async () => {
    const { drain, reports, set, t, userId } = await setup();
    await set("phone", true);
    await t.run((ctx) =>
        ctx.db.insert("accountDeletionJobs", {
            errorCode: null,
            expiresAt: Date.now() + 60_000,
            googleReceiptChallengeHash: null,
            googleReceiptDigest: null,
            phase: "providersRevoked",
            provider: "credentialOnly",
            secretHash: "hash",
            userId,
        })
    );
    await expect(set("tablet", true)).rejects.toThrow("Unauthenticated");
    await expect(t.query(internal.analyticsChoices.sharedBy, { userId })).resolves.toBeNull();
    await drain();
    expect(reports).toStrictEqual([]);
});

test("an app-open report replaces the pending consent report", async () => {
    const { drain, reports, set, t, userId } = await setup();
    await set("phone", true);
    await t.action(internal.revenuecat.reportPlan, { appUserId: userId });
    await drain();
    expect(reports).toMatchObject([{ properties: { $set: { plan: "free" } } }]);
});

test("an older app changing analytics preserves the device's crash consent", async () => {
    const { account, set, t, userId } = await setup();
    await account.mutation(api.analyticsChoices.set, {
        crash: true,
        deviceId: "phone",
        profileId: "home",
        share: true,
    });
    await set("phone", false);
    await expect(t.query(internal.analyticsChoices.crashReportUsers, { userIds: [userId] })).resolves.toStrictEqual([
        userId,
    ]);
});
