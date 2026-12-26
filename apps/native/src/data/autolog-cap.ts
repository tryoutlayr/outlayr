import { namedZone, toPickerDate, DEVICE_ZONE } from "@outlayr/money/zoned-calendar";

import type { Database } from "@/db/client";
import { monthUsage } from "@/domain/autolog-cap";
import { projectEntries } from "@/domain/automatic-entries";
import { monthlyResetDate } from "@/domain/free-plan";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { useAuthSession } from "@/lib/auth-session";

import { useMeta } from "./app-meta";
import { useNow } from "./use-now";

export function useEntryUsage(db: Database) {
    const ledger = useMeta(db, "automaticEntries");
    const usage = useMeta(db, "autologUsage");
    const { accountId } = useAuthSession();
    const now = useNow();
    if (ledger && ledger.active.accountId !== accountId) {
        return { usage: {}, reset: null };
    }
    const snapshot = ledger?.active.snapshot;
    const reset =
        snapshot && now < snapshot.resetsAt
            ? toPickerDate(new Date(snapshot.resetsAt), namedZone(snapshot.timeZone) ?? DEVICE_ZONE)
            : null;
    return { usage: projectEntries(usage, ledger, now), reset: accountId === null ? monthlyResetDate(now) : reset };
}

export function useAutologUsage(db: Database) {
    const access = useMeta(db, "autologAccess");
    const { usage, reset } = useEntryUsage(db);
    const queued = useMeta(db, "autologWaiting");
    return {
        access,
        cap: FREE_FILLED_PER_MONTH,
        queued,
        reset,
        total: Object.values(usage).reduce((sum, month) => sum + month.used, 0),
        used: monthUsage(usage, useNow()).used,
        waiting: queued.length,
    };
}
