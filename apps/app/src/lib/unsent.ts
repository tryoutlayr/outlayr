import type { PushRow } from "@outlayr/backend/confect/sync";

import { forgetBarCounts } from "./bar-counts";
import { HISTORY_COOKIE } from "./ledger-history";
import { clearLedgerCopy } from "./ledger-vault";
import { PERSONAL_PROFILE_KEY, profileKeyOf } from "./profile";
import { forgetPush } from "./web-push";

export const UNSENT_PREFIX = "outlayr-unsent:";

export interface Unsent {
    /** The last erase known when the rows were written, by the server's clock. */
    madeAfter?: number;
    profileId: string | null;
    /** The server said no, so it goes again only when the person asks. */
    refused?: true;
    rows: PushRow[];
    userId: string;
}

export const unsentPrefix = (profileId: string | null) => `${UNSENT_PREFIX}${profileKeyOf(profileId)}:`;

const LEGACY_KEY = /^outlayr-unsent:[^:]+$/u;

const OLD_COPY_DATABASE = "outlayr-ledger";
const OLD_COPY_COOKIE = "ledger_copy";

let forgotten = false;
let sendsStopped = false;
const stops = new Set<() => void>();

// Sign-out's navigation fires a pagehide, which pushes a held commit after forgetLedger has run.
export function keepUnsent(key: string, value: string) {
    if (forgotten) {
        return;
    }
    try {
        localStorage.setItem(key, value);
    } catch {
        // Storage is off or full: the push is still the normal path.
    }
}

export const readUnsent = (key: string) => {
    try {
        // SAFETY: only a committer writes this prefix, as JSON of an Unsent. The server validates every row it is sent.
        return JSON.parse(localStorage.getItem(key) ?? "null") as Unsent | null;
    } catch {
        return null;
    }
};

export const dropUnsent = (key: string) => {
    try {
        localStorage.removeItem(key);
    } catch {
        // Storage is off, so nothing was kept.
    }
};

export function onUnsentStop(stop: () => void) {
    stops.add(stop);
    return () => {
        stops.delete(stop);
    };
}

export const unsentWritesStopped = () => sendsStopped;

export function stopUnsentWrites() {
    forgotten = true;
    sendsStopped = true;
    for (const stop of stops) {
        stop();
    }
}

const allUnsentKeys = () => {
    try {
        return Object.keys(localStorage).filter((name) => name.startsWith(UNSENT_PREFIX));
    } catch {
        return [];
    }
};

// Rows left for the next load hold this account's entries, which must not outlive the session on a shared browser.
const forgetUnsent = () => {
    for (const key of allUnsentKeys()) {
        dropUnsent(key);
    }
};

export const unsentKeys = (profileId: string | null) => {
    try {
        const prefix = unsentPrefix(profileId);
        return Object.keys(localStorage).filter(
            (name) => name.startsWith(prefix) || (profileId === null && LEGACY_KEY.test(name))
        );
    } catch {
        return [];
    }
};

export function forgetProfileUnsent(profileId: string | null) {
    try {
        for (const key of unsentKeys(profileId)) {
            localStorage.removeItem(key);
        }
    } catch {
        // Storage is off, so nothing was kept.
    }
}

/**
 * Drops what was written before the erase `at` for the ledgers it took: `erased` lost their rows, and `gone` are the
 * ones of those that do not stay. What was never refused in a ledger that stays is left for the server to judge. In a
 * ledger the erase spared, everything counts as written since.
 */
export function settleUnsent(at: number, { erased, gone }: { erased: readonly string[]; gone: readonly string[] }) {
    for (const key of allUnsentKeys()) {
        const [owner = "", id] = key.slice(UNSENT_PREFIX.length).split(":");
        const profileId = id === undefined || owner === PERSONAL_PROFILE_KEY ? null : owner;
        const unsent = readUnsent(key);
        if ((unsent?.madeAfter ?? 0) < at) {
            const isErased = profileId === null || erased.includes(profileId);
            if ((profileId !== null && gone.includes(profileId)) || (isErased && unsent?.refused)) {
                dropUnsent(key);
            } else if (unsent && !isErased) {
                keepUnsent(key, JSON.stringify({ ...unsent, madeAfter: at } satisfies Unsent));
            }
        }
    }
}

// Browsers that ran the IndexedDB build still hold a full copy of the ledger, unencrypted.
export function dropOldCopy() {
    try {
        indexedDB.deleteDatabase(OLD_COPY_DATABASE);
    } catch {
        // No IndexedDB, so no copy.
    }
    void window.cookieStore?.delete({ name: OLD_COPY_COOKIE, path: "/" }).catch(() => undefined);
}

export async function forgetLedger() {
    forgotten = true;
    forgetUnsent();
    dropOldCopy();
    void window.cookieStore?.delete({ name: HISTORY_COOKIE, path: "/" }).catch(() => undefined);
    await Promise.all([forgetBarCounts(), forgetPush(), clearLedgerCopy()]);
}
