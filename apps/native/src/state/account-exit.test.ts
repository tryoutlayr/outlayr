import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { expect, test } from "vite-plus/test";

import { runAccountLifecycle } from "@/lib/account-lifecycle";

import { accountExitFailure } from "./account-exit";

const eraseEverything = (fails: { device?: boolean; marker?: boolean; provider?: boolean }) =>
    Effect.runPromise(
        runAccountLifecycle("deleteAll", {
            advanceDeletion: () => Effect.succeed({ phase: "complete" as const }),
            allowLocal: () => undefined,
            beginDeviceReset: () => (fails.marker ? Effect.fail(new Cause.UnknownError("no space left")) : Effect.void),
            clearDeletionSecret: () => Effect.void,
            eraseBilling: () => Effect.succeed({ phase: "billingErased" as const }),
            navigateToLedger: () => undefined,
            persistDeletionSecret: () => Effect.void,
            prepareDeletion: () => Effect.succeed({ receiptChallenge: "receipt", resumeSecret: "secret" }),
            quiesce: () => Effect.void,
            resetDevice: () =>
                fails.device
                    ? Effect.fail(new Cause.UnknownError("a store is still open"))
                    : Effect.succeed({ failures: [] }),
            revokeProvider: () => (fails.provider ? Effect.fail(new Cause.UnknownError("offline")) : Effect.void),
        }).pipe(Effect.sandbox, Effect.flip)
    );

// "Your account couldn't be deleted" about an account that is already gone would send someone to sign in to it.
test("says the account is still there only when the deletion itself stopped", async () => {
    expect(accountExitFailure("deleteAll", await eraseEverything({ marker: true }))).toBe("delete");
    expect(accountExitFailure("deleteAll", await eraseEverything({ provider: true }))).toBe("delete");
    expect(accountExitFailure("deleteAll", await eraseEverything({ device: true }))).toBe("device");
});
