import { useAtomValue } from "@effect/atom-react/Hooks";
import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { DrizzleQueryError } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { use } from "react";

import { LocalDatabase, LocalDatabaseError } from "@/data/local-database";
import type { Database } from "@/db/client";
import type { DeviceRecoveryError } from "@/lib/device-reset-recovery";
import { appRuntime } from "@/lib/runtime";

export type LocalDataStatus = "opening" | "ready" | "error";

export interface LocalDataContextValue {
    db: Database | null;
    error: Error | null;
    /** Re-runs the whole open, migrate, seed sequence, not just the failed step. */
    retry: () => void;
    status: LocalDataStatus;
}

export type RecoveryStage =
    | { step: "confirm"; method?: "apple" | "google" | "password"; error?: string }
    | { step: "cloud" | "device" | "open" | "erase"; failed?: boolean }
    | { step: "active" | "fresh"; failed?: boolean };

// The keyed auth provider remounts the entire screen during sign-in and again when prepare revokes the session.
export const deletionRecoveryAtom = Atom.make<RecoveryStage | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("local-data:deletion-recovery")
);

export const localDataAtom = appRuntime
    .atom(({ registry }) => {
        const onCloudDeleted = () => {
            if (registry.get(deletionRecoveryAtom)?.step === "cloud") {
                registry.set(deletionRecoveryAtom, { step: "device" });
            }
        };
        // Imported lazily: the reset reaches every device store, a native graph no consumer of this module should load.
        return Effect.promise(() => import("@/lib/device-reset-recovery")).pipe(
            Effect.flatMap((recovery) => recovery.recoverInterruptedReset(onCloudDeleted)),
            Effect.andThen(LocalDatabase),
            Effect.flatMap((local) => local.open()),
            Effect.tapError((error) =>
                Effect.sync(() => {
                    const stage = registry.get(deletionRecoveryAtom);
                    if (error instanceof LocalDatabaseError) {
                        registry.set(
                            deletionRecoveryAtom,
                            stage?.step === "open" ? { failed: true, step: "open" } : null
                        );
                    } else if (error.needsSignIn) {
                        registry.set(deletionRecoveryAtom, { step: "confirm" });
                    } else if (
                        stage &&
                        (stage.step === "cloud" ||
                            stage.step === "device" ||
                            stage.step === "erase" ||
                            stage.step === "open")
                    ) {
                        registry.set(deletionRecoveryAtom, { step: stage.step, failed: true });
                    } else {
                        registry.set(deletionRecoveryAtom, null);
                    }
                })
            ),
            Effect.tap(() => Effect.sync(() => registry.set(deletionRecoveryAtom, null)))
        );
    })
    .pipe(Atom.keepAlive, Atom.withLabel("local-data:open"));

const OPENING = { db: null, error: null, status: "opening" } as const;

export function localDataState(
    result: AsyncResult.AsyncResult<Database, DeviceRecoveryError | LocalDatabaseError>
): Omit<LocalDataContextValue, "retry"> {
    if (result.waiting || AsyncResult.isInitial(result)) {
        return OPENING;
    }
    if (AsyncResult.isSuccess(result)) {
        return { db: result.value, error: null, status: "ready" };
    }
    const squashed = Cause.squash(result.cause);
    const stageFailure = squashed instanceof LocalDatabaseError ? squashed.cause : squashed;
    const failure = stageFailure instanceof DrizzleQueryError ? stageFailure.cause : stageFailure;
    return { db: null, error: failure instanceof Error ? failure : new Error(String(failure)), status: "error" };
}

export function useLocalData(): LocalDataContextValue {
    const registry = use(RegistryContext);
    return {
        ...localDataState(useAtomValue(localDataAtom)),
        retry: () => {
            registry.refresh(localDataAtom);
        },
    };
}

// The root layout holds the splash until `ready`, so a throw here means that gate was bypassed.
export function useDatabase(): Database {
    const { db } = useLocalData();
    if (db == null) {
        throw new Error("useDatabase was called outside the root splash gate: the local database is not ready yet");
    }
    return db;
}
