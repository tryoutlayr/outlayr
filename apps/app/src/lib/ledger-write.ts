import type { PushRow } from "@outlayr/backend/confect/sync";
import { api } from "@outlayr/backend/convex/_generated/api";
import type { DbClient } from "@tanstack/react-db";
import type { FunctionArgs, FunctionReturnType } from "convex/server";

import { PROFILE, PUSHER } from "./db-keys";
import { profileArgs } from "./profile";
import { answerOrThrow } from "./sync-answer";
import { reconnected, recordSuperseded } from "./sync-status";

type PushRef = typeof api.sync.pushV2;

export interface LedgerPusher {
    mutation: (mutation: PushRef, args: FunctionArgs<PushRef>) => Promise<FunctionReturnType<PushRef>>;
}

export const settingsRows = (settings: Readonly<Record<string, string>>, updatedAt: number): PushRow[] =>
    Object.entries(settings).map(([localId, value]) => ({
        deletedAt: null,
        fields: { value },
        localId,
        table: "appMeta",
        updatedAt,
    }));

const BATCH = 100;
const DEVICE_KEY = "outlayr-device-id";

let fallbackDevice: string | undefined;

export function profileOf(db: DbClient) {
    return db.getDependency<string | null>(PROFILE) ?? null;
}

export function webDeviceId() {
    try {
        const stored = localStorage.getItem(DEVICE_KEY);
        if (stored) {
            return stored;
        }
        const minted = `web-${crypto.randomUUID()}`;
        localStorage.setItem(DEVICE_KEY, minted);
        return minted;
    } catch {
        fallbackDevice ??= `web-${crypto.randomUUID()}`;
        return fallbackDevice;
    }
}

/**
 * The server ages rows by `sentAt`, to tell what an erase covers. Convex keeps a push made offline and sends it as it
 * was, so one waits here instead: an hour in that queue would read as a browser whose clock is an hour behind.
 */
export async function sendRows(pusher: LedgerPusher, args: Omit<FunctionArgs<PushRef>, "sentAt">) {
    const waiting = reconnected();
    if (waiting) {
        await waiting;
    }
    return answerOrThrow(await pusher.mutation(api.sync.pushV2, { ...args, sentAt: Date.now() }));
}

/**
 * `broughtAt` is when a backup was restored: its rows can be older than an erase and still belong here. `accountId` is
 * who wrote the rows: the server refuses them when someone else has signed in since.
 */
export async function pushRows(
    db: DbClient,
    rows: readonly PushRow[],
    onPushed?: (count: number, seq: number, superseded: number) => void,
    origin: Pick<FunctionArgs<PushRef>, "accountId" | "broughtAt"> = {}
) {
    const pusher = db.requireDependency<LedgerPusher>(PUSHER);
    const deviceId = webDeviceId();
    const profileId = profileOf(db);
    let pushedSeq = 0;
    let superseded = 0;
    for (let start = 0; start < rows.length; start += BATCH) {
        const batch = rows.slice(start, start + BATCH);
        // oxlint-disable-next-line no-await-in-loop -- the server hands out seq in push order, so batches go one at a time.
        const { nextSeq, superseded: lost } = await sendRows(pusher, {
            deviceId,
            rows: batch,
            ...profileArgs(profileId),
            ...origin,
        });
        superseded += lost ?? 0;
        pushedSeq = nextSeq - 1;
        recordSuperseded(superseded);
        onPushed?.(Math.min(start + BATCH, rows.length), pushedSeq, superseded);
    }
    return pushedSeq;
}
