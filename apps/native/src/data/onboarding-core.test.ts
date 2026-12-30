import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import { migratedDatabase } from "@/db/test-database";

import { Meta } from "./app-meta-core";
import { finishOnboarding, settleLegacyOnboarding } from "./onboarding-core";

describe("settleLegacyOnboarding", () => {
    let db: Database;
    beforeEach(() => {
        db = migratedDatabase();
    });

    it("backfills onboardingComplete for a pre-flow ledger and stamps the marker", async () => {
        await Effect.runPromise(Meta.set(db, "currencyChosen", true));

        await Effect.runPromise(settleLegacyOnboarding(db));

        await expect(Effect.runPromise(Meta.get(db, "onboardingComplete"))).resolves.toBe(true);
        await expect(Effect.runPromise(Meta.get(db, "onboardingGateMigrated"))).resolves.toBe(true);
    });
});

describe("finishOnboarding", () => {
    it("forgets the open steps, so a later first run on this device starts at its welcome screen", async () => {
        const db = migratedDatabase();
        await Effect.runPromise(
            Meta.set(db, "onboardingPath", [{ name: "onboarding/plan", params: { amount: "1800" } }])
        );

        await Effect.runPromise(finishOnboarding(db, "flow"));

        await expect(Effect.runPromise(Meta.get(db, "onboardingPath"))).resolves.toStrictEqual([]);
    });
});
