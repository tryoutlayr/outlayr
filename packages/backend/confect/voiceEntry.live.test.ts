/// <reference types="vite/client" />

// Opt-in: RUN_LIVE_MODEL_TESTS=1 plus the configured text provider's key. Transcription is skipped: each turn
// spends a stream credit planted here, so no speech key or recorded clip is needed.

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { liveModel } from "@outlayr/ai/testing";
import { route } from "@outlayr/model-router/route";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vite-plus/test";

import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, seedProUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");

const model = await liveModel(route({ feature: "voice_entry" }));

describe.skipIf(model === undefined)("voice thread, live", () => {
    it("a sentence becomes a draft, and the next sentence corrects it in place", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const asUser = authenticatedAs(t, await seedProUser(t));
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread");
        }
        const context = {
            accounts: ["Amex", "Checking"],
            aiConsent: AI_CONSENT_VERSION,
            categoryTree: [
                { children: ["Coffee"], name: "Food" },
                { children: [], name: "Groceries" },
            ],
            currency: "USD",
            language: "en-US",
            threadId,
            today: "2026-09-03",
        };
        const say = async (transcript: string) => {
            const takeId = await t.run((ctx) => ctx.db.insert("voiceStreamCredits", { threadId }));
            const args = { ...context, takeId, transcript };
            await expect(asUser.action(api.voiceEntry.previewText, args)).resolves.toMatchObject({ status: "ok" });
            return asUser.action(api.voiceEntry.speakText, args);
        };

        await expect(say("Twelve fifty at Starbucks yesterday on the Amex")).resolves.toMatchObject({ status: "ok" });
        const [first] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(first?.proposed?.draft).toMatchObject({
            accountName: "Amex",
            amount: 12.5,
            date: "2026-09-02",
            domain: "starbucks.com",
            kind: "entry",
        });
        expect(first?.proposed?.quotes).toContainEqual(expect.objectContaining({ field: "amount" }));

        await expect(say("No, fue hoy y ponlo en Groceries")).resolves.toMatchObject({ status: "ok" });
        const [, second] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(second?.proposed?.draft).toMatchObject({
            accountName: "Amex",
            amount: 12.5,
            categoryName: "Groceries",
            date: "2026-09-03",
            kind: "entry",
        });

        await expect(say("También pagué siete euros por un taxi")).resolves.toMatchObject({ status: "ok" });
        const third = (await asUser.query(api.voiceEntry.turns, { threadId })).at(2);
        expect(third?.proposed?.draft).toMatchObject({
            accountName: null,
            amount: 7,
            currency: "EUR",
            date: context.today,
            kind: "entry",
            recurrence: null,
        });
        expect(third?.proposed?.draft).not.toMatchObject({ merchant: "Starbucks" });

        await expect(say("14:50 For lunch at Chipotle.")).resolves.toMatchObject({ status: "ok" });
        const fourth = (await asUser.query(api.voiceEntry.turns, { threadId })).at(3);
        expect(fourth?.proposed?.draft).toMatchObject({ amount: 14.5, merchant: "Chipotle" });
    }, 120_000);
});
