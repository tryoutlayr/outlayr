import * as Effect from "effect/Effect";

import { reconcileOnce, retryReconcile } from "@/data/adoption-retry";
import type { AdoptionSlot, ReconciledStatus } from "@/data/adoption-retry";
import { isAnothers } from "@/data/ledger-adoption";
import type { Database } from "@/db/client";
import { resumePersistedCloudDeletion } from "@/lib/deletion-resume";
import { appRuntime } from "@/lib/runtime";

import { createRuntimeCommand } from "./atom-command";
import { logged } from "./entry-save";
import { reconcileAdoption } from "./lifecycle-commands";

interface ReconcileInput {
    db: Database;
    report: (status: ReconciledStatus) => void;
    slot: AdoptionSlot;
}

// The app can close on a deletion the server then completes, and a new account can sign in before anything else asks.
// Until it is known to be done, the ledger is still the deleted account's, and the check asks about it.
const finishDeletion = Effect.fn("Adoption.finishDeletion")(function* finishDeletion(db: Database, accountId: string) {
    if (yield* isAnothers(db, accountId)) {
        yield* resumePersistedCloudDeletion().pipe(Effect.timeout("15 seconds"));
    }
}, logged("Failed to finish deleting the account before"));

const reconcileAndReport = ({ db, report, slot }: ReconcileInput) =>
    reconcileOnce(
        slot,
        Effect.andThen(finishDeletion(db, slot.accountId), reconcileAdoption({ accountId: slot.accountId, db }))
    ).pipe(Effect.flatMap((status) => Effect.sync(() => report(status))));

export const reconcileLedgerCommand = createRuntimeCommand(appRuntime, {
    execute: reconcileAndReport,
    label: "adoption:reconcile-ledger",
});

export const retryLedgerReconcileCommand = createRuntimeCommand(appRuntime, {
    execute: (input: ReconcileInput) => retryReconcile(input.slot, reconcileAndReport(input)),
    label: "adoption:retry-reconcile-ledger",
});
