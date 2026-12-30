import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import { describe, expect, it, vi } from "vite-plus/test";

import { createAdoptionRetry, createAdoptionSlot, reconcileOnce } from "./adoption-retry";
import type { AdoptionOutcome } from "./adoption-retry";

describe("adoption retry", () => {
    it("retries once for each check that did not go through", async () => {
        const retry = createAdoptionRetry();
        const run = vi.fn();
        const reconcile = Effect.sync(run);

        retry.schedule();
        await expect(Effect.runPromise(retry.run(reconcile))).resolves.toBe(true);
        await expect(Effect.runPromise(retry.run(reconcile))).resolves.toBe(false);
        retry.schedule();
        await expect(Effect.runPromise(retry.run(reconcile))).resolves.toBe(true);
        expect(run).toHaveBeenCalledTimes(2);
    });

    it("shares one reconcile between overlapping callers and frees the slot after", async () => {
        const slot = createAdoptionSlot("acct-1");
        const run = vi.fn();
        let land: (outcome: AdoptionOutcome) => void = () => undefined;
        const reconcile = Effect.promise(
            () =>
                new Promise<AdoptionOutcome>((resolve) => {
                    run();
                    land = resolve;
                })
        );

        const first = Effect.runPromise(reconcileOnce(slot, reconcile));
        const second = Effect.runPromise(reconcileOnce(slot, reconcile));
        land("both");

        await expect(first).resolves.toBe("both");
        await expect(second).resolves.toBe("both");
        expect(run).toHaveBeenCalledOnce();
        expect(slot.inFlight).toBeNull();
    });

    it("settles a failed reconcile and arms a retry", async () => {
        const slot = createAdoptionSlot("acct-1");
        const retried = vi.fn();

        await expect(
            Effect.runPromise(reconcileOnce(slot, Effect.fail("offline")).pipe(Effect.provide(Logger.layer([]))))
        ).resolves.toBe("settled");
        await expect(Effect.runPromise(slot.retry.run(Effect.sync(retried)))).resolves.toBe(true);
        expect(retried).toHaveBeenCalledOnce();
    });
});
