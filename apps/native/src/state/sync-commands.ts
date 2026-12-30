import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import { optInFreeSync, runAdoption } from "@/data/ledger-adoption";
import { offerSyncNotice, withSyncNoticeAnswered } from "@/data/sync-notice";
import { resumeSync, setSyncEnabled } from "@/data/sync-outbox-core";
import type { Database } from "@/db/client";
import { RESUME_ADOPTION } from "@/domain/ledger-adoption";
import { adoptionEngine } from "@/lib/adoption-engine";
import { appRuntime } from "@/lib/runtime";
import { requestSyncNudge } from "@/lib/sync-nudge";

import { createRuntimeCommand } from "./atom-command";

const syncCommand = <W, A, E>(label: string, execute: (input: W) => Effect.Effect<A, E>) =>
    createRuntimeCommand(appRuntime, {
        execute,
        label: `sync:${label}`,
    });

/** `optIn` is for a free account that has not said yes to syncing yet. */
export const turnSyncOnCommand = syncCommand(
    "turn-on",
    ({ accountId, db, optIn }: { accountId: string; db: Database; optIn: boolean }) => {
        const engine = adoptionEngine(db, accountId);
        const start = optIn
            ? optInFreeSync(db, engine, accountId)
            : runAdoption(db, engine, RESUME_ADOPTION, accountId);
        return withSyncNoticeAnswered(db, accountId, start);
    }
);

export const turnSyncOffCommand = syncCommand("turn-off", ({ accountId, db }: { accountId: string; db: Database }) =>
    withSyncNoticeAnswered(db, accountId, setSyncEnabled(db, false))
);

export const offerSyncNoticeCommand = syncCommand("offer-notice", (input: { accountId: string; db: Database }) =>
    offerSyncNotice(input.db, input.accountId)
);

export const keepSyncOffCommand = syncCommand("keep-off", (input: { accountId: string; db: Database }) =>
    withSyncNoticeAnswered(input.db, input.accountId, Effect.void)
);

export const resumeSyncCommand = syncCommand("resume", (input: { accountId: string; db: Database }) =>
    resumeSync(input.db, input.accountId)
);

export const optInFreeSyncCommand = syncCommand("opt-in-free", (input: { accountId: string | null; db: Database }) =>
    optInFreeSync(input.db, adoptionEngine(input.db, input.accountId), input.accountId)
);

export const markFreeSyncSheetSeenCommand = syncCommand("mark-free-sync-sheet-seen", (input: { db: Database }) =>
    Meta.set(input.db, "freeSyncSheetSeen", true)
);

/** A Pro purchase lifts the free cap, so clear it and ask for a pass rather than wait for the next foreground. */
export const releaseSyncLimitCommand = syncCommand("release-limit", (input: { db: Database }) =>
    Meta.remove(input.db, ["syncHeldByLimit"]).pipe(Effect.andThen(Effect.sync(requestSyncNudge)))
);
