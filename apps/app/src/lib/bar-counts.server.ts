import { createHmac } from "node:crypto";

import { getSessionCookie } from "better-auth/cookies";

/** Names this ledger to this session alone, so a saved count says nothing about whose it is and fits nobody else. */
export const barTag = (headers: Headers, token: string, ledger: string) =>
    createHmac("sha256", getSessionCookie(headers) ?? token)
        .update(JSON.stringify(["outlayr-bar", ledger]))
        .digest("base64url");
