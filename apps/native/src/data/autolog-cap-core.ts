import * as Effect from "effect/Effect";

import type { Database } from "@/db/client";
import { monthUsage, withAutologEntry } from "@/domain/autolog-cap";
import { projectEntries, queueEntry } from "@/domain/automatic-entries";
import { newId } from "@/domain/ids";
import type { AutologAccess, AutologUsage } from "@/domain/meta-values";
import { posthog } from "@/lib/posthog";
import type { PendingWrite } from "@/lib/queue-file";

import { Meta } from "./app-meta-core";
import { readEntries } from "./automatic-entries-core";
import { noteLimitHit } from "./limit-hit-core";

export const readAutologAccess = (db: Database) => Meta.get(db, "autologAccess");

export const writeAutologAccess = (db: Database, access: AutologAccess) => Meta.set(db, "autologAccess", access);

export const readAutologUsage = Effect.fn("Autolog.usage")(function* readAutologUsage(db: Database, now: number) {
    return projectEntries(yield* Meta.get(db, "autologUsage"), yield* Meta.get(db, "automaticEntries"), now);
});

export const readAutologWaiting = (db: Database) => Meta.get(db, "autologWaiting");

export const writeAutologWaiting = (db: Database, writes: readonly PendingWrite[]) =>
    Meta.set(db, "autologWaiting", writes);

export const holdAutologWrite = Effect.fn("Autolog.hold")(function* holdAutologWrite(
    db: Database,
    usage: AutologUsage,
    write: PendingWrite,
    at: number
) {
    if (!monthUsage(usage, at).held) {
        posthog?.capture("limit_hit", { limit: "autolog" });
    }
    yield* noteLimitHit(db);
    const next = withAutologEntry(usage, at, "held");
    const waiting = yield* readAutologWaiting(db);
    yield* writeAutologWaiting(db, waiting.some((kept) => kept.id === write.id) ? waiting : [...waiting, write]);
    yield* Meta.set(db, "autologUsage", next);
    return next;
});

export const countAutologEntry = Effect.fn("Autolog.count")(function* countAutologEntry(
    db: Database,
    usage: AutologUsage,
    at: number
) {
    const state = queueEntry(yield* readEntries(db, at), newId(), at);
    yield* Meta.set(db, "automaticEntries", state);
    const next = projectEntries(usage, state, at);
    yield* Meta.set(db, "autologUsage", next);
    return next;
});
