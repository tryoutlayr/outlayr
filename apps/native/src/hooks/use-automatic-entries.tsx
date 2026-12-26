import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";
import { useState } from "react";

import { useMeta } from "@/data/app-meta";
import { activateEntries, updateEntries } from "@/data/automatic-entries-core";
import type { Database } from "@/db/client";
import { acknowledgeEntries, entryBatch } from "@/domain/automatic-entries";
import { useUsageLimits } from "@/hooks/use-usage-limits";
import { useAuthSession } from "@/lib/auth-session";
import { cloudMutation, useCloudAccount, useCloudSocketDown } from "@/lib/convex";
import { useMirror, useTimers } from "@/lib/lifecycle";
import { voidFlowCommand } from "@/state/entry-commands";
import { useAtomCommand } from "@/state/use-atom-command";

const DAY = 86_400_000;

export function AutomaticEntrySync({ db }: { db: Database }) {
    const { accountId, gate } = useAuthSession();
    const connected = useCloudAccount();
    const offline = useCloudSocketDown();
    const run = useAtomCommand(voidFlowCommand);
    const ledger = useMeta(db, "automaticEntries");
    useMirror([db, accountId, gate], () => {
        if (gate === "restoring" || gate === "unconfigured") {
            return;
        }
        void run(activateEntries(db, accountId).pipe(Effect.catchCause(() => Effect.void)));
    });
    return connected && !offline && accountId !== null && ledger?.active.accountId === accountId ? (
        <SyncBalance db={db} accountId={accountId} />
    ) : null;
}

function SyncBalance({ db, accountId }: { db: Database; accountId: string }) {
    const balance = useMeta(db, "automaticEntries")?.active;
    // A previous account can still have a cached result while the new session connects.
    const remote = useUsageLimits(accountId)?.automaticEntries;
    const [tick, setTick] = useState(0);
    const timers = useTimers();
    const run = useAtomCommand(voidFlowCommand);
    const snapshot = balance?.snapshot;
    const resetsAt = snapshot?.resetsAt;
    const pending = balance?.pending.length;
    const legacy = balance?.legacy?.at;
    useMirror([resetsAt], () => {
        if (resetsAt === undefined) {
            return;
        }
        const wake = () => {
            const left = resetsAt - Date.now();
            if (left <= 0) {
                setTick((n) => n + 1);
            } else {
                cancel = timers.after(Math.min(left, DAY), wake);
            }
        };
        let cancel = timers.after(Math.max(0, Math.min(resetsAt - Date.now(), DAY)), wake);
        return () => cancel();
    });
    useMirror([db, accountId, pending, legacy, tick], () => {
        if (!balance || balance.accountId !== accountId) {
            return;
        }
        const batch = entryBatch(balance);
        if (!batch) {
            return;
        }
        let stopped = false;
        let cancel: (() => void) | undefined;
        const sync = cloudMutation(api.limits.syncAutomaticEntries, batch).pipe(
            Effect.flatMap((result) => updateEntries(db, (state) => acknowledgeEntries(state, batch, result)))
        );
        void run(
            sync.pipe(
                Effect.catchCause(() =>
                    Effect.sync(() => {
                        if (!stopped) {
                            cancel = timers.after(30_000, () => setTick((n) => n + 1));
                        }
                    })
                )
            )
        );
        return () => {
            stopped = true;
            cancel?.();
        };
    });
    // A live result can already include a submitted batch. Only the mutation can acknowledge those IDs.
    useMirror(
        [db, accountId, pending, legacy, remote?.startsAt, remote?.used, snapshot?.startsAt, snapshot?.used],
        () => {
            if (!remote || pending !== 0 || legacy !== undefined || !snapshot) {
                return;
            }
            if (
                remote.startsAt < snapshot.startsAt ||
                (remote.startsAt === snapshot.startsAt && remote.used <= snapshot.used)
            ) {
                return;
            }
            void run(
                updateEntries(db, (state) => acknowledgeEntries(state, { accountId, operations: [] }, remote)).pipe(
                    Effect.catchCause(() => Effect.void)
                )
            );
        }
    );
    return null;
}
