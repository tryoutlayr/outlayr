import { createHash, createHmac } from "node:crypto";

import { getSessionCookie } from "better-auth/cookies";

import type { Profile } from "./account-state";
import type { AccountView } from "./account-view";
import type { LightPath } from "./ledger-window";

// Local opt-in until a privacy notice and its effective day are approved.
export function historyKey(url: string, headers: Headers, token: string, profile?: Profile) {
    if (process.env.OUTLAYR_LOCAL_LEDGER !== "1" || new URL(url).hostname !== "127.0.0.1" || !profile?.sessionId) {
        return undefined;
    }
    return createHmac("sha256", getSessionCookie(headers) ?? token)
        .update(JSON.stringify(["outlayr-history-v1", url, profile.id, profile.sessionId]))
        .digest("base64url");
}

// Per-process and session private. A hit still requires a fresh authenticated read of the ledger clock.
const views = new Map<string, { expires: ReturnType<typeof setTimeout>; view: AccountView }>();
const MAX_VIEWS = 8;
const MAX_BYTES = 4 * 1024 * 1024;
const LIFETIME_MS = 60_000;

export function accountSlot(token: string, path: LightPath | "whole") {
    const key = createHash("sha256")
        .update(JSON.stringify([path, token]))
        .digest("hex");
    const forget = (id: string) => {
        clearTimeout(views.get(id)?.expires);
        views.delete(id);
    };
    return {
        current: views.get(key)?.view,
        save: (view: AccountView) => {
            if (view.cursor === 0 || Buffer.byteLength(JSON.stringify(view.rows)) > MAX_BYTES) {
                return;
            }
            forget(key);
            const oldest = views.keys().next().value;
            if (views.size >= MAX_VIEWS && oldest !== undefined) {
                forget(oldest);
            }
            const expires = setTimeout(() => views.delete(key), LIFETIME_MS);
            expires.unref();
            views.set(key, { expires, view });
        },
    };
}
