/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as Effect from "effect/Effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import schema from "../../convex/schema";
import { reader } from "../limits";
import { authenticatedAs, grantPro, modules, seedAuthUser } from "../test.helpers";
import type { SeededIdentity } from "../test.helpers";
import { admitCapture, FREE_CAPTURE_CONFIG } from "./captures";
import { runEdge } from "./runEdge";

function harness() {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    return t;
}

async function caller(t: ReturnType<typeof harness>, identity: SeededIdentity) {
    const tokenIdentifier = await authenticatedAs(t, identity).run(
        async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier
    );
    if (!tokenIdentifier) {
        throw new Error("Expected an authenticated identity");
    }
    return { subject: identity.userId, tokenIdentifier };
}

function spend(t: ReturnType<typeof harness>, key: string, count: number, config = FREE_CAPTURE_CONFIG) {
    return t.run((ctx) => reader.limit(ctx, "capturesFree", { config: { ...config, start: Date.now() }, count, key }));
}

const admit = Effect.succeed({ ok: true });

async function admitted(t: ReturnType<typeof harness>, identity: Awaited<ReturnType<typeof caller>>) {
    let count = 0;
    while (
        count <= FREE_CAPTURE_CONFIG.rate &&
        (await t.run((ctx) => runEdge(admitCapture(ctx, identity, admit)))) === "ok"
    ) {
        count += 1;
    }
    return count;
}

afterEach(() => {
    vi.useRealTimers();
});

describe(admitCapture, () => {
    it("a free user gets the whole pool, then notEntitled", async () => {
        const t = harness();
        const identity = await caller(t, await seedAuthUser(t));

        await expect(admitted(t, identity)).resolves.toBe(FREE_CAPTURES);
    });

    it("counts what a window opened at a 30 allowance already spent", async () => {
        const t = harness();
        const identity = await caller(t, await seedAuthUser(t));
        await spend(t, identity.tokenIdentifier, 5, { ...FREE_CAPTURE_CONFIG, rate: 30 });

        await expect(admitted(t, identity)).resolves.toBe(FREE_CAPTURES - 5);
    });

    it("a window opened at a 30 allowance with 20 spent has nothing left", async () => {
        const t = harness();
        const identity = await caller(t, await seedAuthUser(t));
        await spend(t, identity.tokenIdentifier, 20, { ...FREE_CAPTURE_CONFIG, rate: 30 });

        await expect(admitted(t, identity)).resolves.toBe(0);
    });

    it("a bucket written while it held 10 keeps counting down from 10", async () => {
        const t = harness();
        const identity = await caller(t, await seedAuthUser(t));
        await spend(t, identity.tokenIdentifier, 3, { ...FREE_CAPTURE_CONFIG, rate: 10 });

        await expect(admitted(t, identity)).resolves.toBe(7);
    });

    it("a spent bucket written while it held 10 refills to the whole allowance next window", async () => {
        // The pool resets by calendar month, so 30 days on from the 1st of a long month is still the same window.
        vi.useFakeTimers({ now: Date.UTC(2026, 5, 15), toFake: ["Date"] });
        const t = harness();
        const identity = await caller(t, await seedAuthUser(t));
        await spend(t, identity.tokenIdentifier, 10, { ...FREE_CAPTURE_CONFIG, rate: 10 });
        await expect(admitted(t, identity)).resolves.toBe(0);

        vi.setSystemTime(Date.now() + FREE_CAPTURE_CONFIG.period);

        await expect(admitted(t, identity)).resolves.toBe(FREE_CAPTURES);
    });

    it("a Pro user has no 30-day pool, even after the free pool is spent", async () => {
        const t = harness();
        const seeded = await seedAuthUser(t);
        await grantPro(t, seeded);
        const identity = await caller(t, seeded);
        await spend(t, identity.tokenIdentifier, FREE_CAPTURES);

        for (let index = 0; index < FREE_CAPTURES + 1; index += 1) {
            await expect(t.run((ctx) => runEdge(admitCapture(ctx, identity, admit)))).resolves.toBe("ok");
        }
    });

    it("pools are per user", async () => {
        const t = harness();
        const first = await caller(t, await seedAuthUser(t));
        const second = await caller(t, await seedAuthUser(t));
        await spend(t, first.tokenIdentifier, FREE_CAPTURES);

        await expect(t.run((ctx) => runEdge(admitCapture(ctx, first, admit)))).resolves.toBe("notEntitled");
        await expect(t.run((ctx) => runEdge(admitCapture(ctx, second, admit)))).resolves.toBe("ok");
    });
});
