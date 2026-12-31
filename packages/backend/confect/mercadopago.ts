import type { MercadoPagoError } from "@outlayr/banking/mercadopago/api";
import type { LinkPlatform } from "@outlayr/banking/provider";
import { ConvexError } from "convex/values";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { nativeAppUrl, siteUrl } from "./lib/config";
import { sha256Hex } from "./lib/sha256Hex";

const WEB_RETURN_PATH = "/settings/connections/mercado-pago";
const NATIVE_RETURN_HOST = "mercadopago";
const STATE = /^[\w-]{43}$/;

const REFUSALS = {
    accountDeleting: { code: "ACCOUNT_DELETING", message: "This account is being deleted" },
    otherAccount: {
        code: "MERCADOPAGO_OTHER_ACCOUNT",
        message: "Disconnect the linked Mercado Pago account before linking another",
    },
    proRequired: { code: "PRO_REQUIRED", message: "Outlayr Pro is required for Mercado Pago" },
    signInExpired: { code: "MERCADOPAGO_SIGN_IN_EXPIRED", message: "This Mercado Pago sign-in can no longer be used" },
    unauthenticated: { code: "UNAUTHENTICATED", message: "Sign in to link Mercado Pago" },
    unavailable: { code: "MERCADOPAGO_UNAVAILABLE", message: "Mercado Pago is not available" },
    unreachable: { code: "MERCADOPAGO_UNREACHABLE", message: "Mercado Pago did not answer" },
} as const;

export const refuse = (reason: keyof typeof REFUSALS) => Effect.die(new ConvexError(REFUSALS[reason]));

export const refusals = {
    AccountDeleting: () => refuse("accountDeleting"),
    MercadoPagoError: (error: MercadoPagoError) =>
        error.reason === "invalidGrant"
            ? refuse("signInExpired")
            : Console.warn(`[mercadopago] ${error.message}`).pipe(Effect.andThen(refuse("unreachable"))),
    ProRequired: () => refuse("proRequired"),
    Unauthenticated: () => refuse("unauthenticated"),
};

const base64Url = (bytes: Uint8Array) =>
    btoa(String.fromCodePoint(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");

export const randomToken = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

export const challengeFor = Effect.fn("MercadoPago.challengeFor")(function* challengeFor(verifier: string) {
    const digest = yield* Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    return base64Url(new Uint8Array(digest));
});

const Grant = Schema.fromJsonString(Schema.Struct({ accessToken: Schema.String, refreshToken: Schema.String }));
export type Grant = typeof Grant.Type;

export const encodeGrant = Schema.encodeSync(Grant);
// An option, because a decoding error would quote the tokens.
export const decodeGrant = Schema.decodeOption(Grant);

const returnUrl = Effect.fn("MercadoPago.returnUrl")(function* returnUrl(platform: LinkPlatform) {
    if (platform === "web") {
        return new URL(WEB_RETURN_PATH, yield* siteUrl).href;
    }
    const app = yield* nativeAppUrl;
    return `${app}${app.endsWith("/") ? "" : "/"}${NATIVE_RETURN_HOST}`;
});

/**
 * Mercado Pago sends the browser here after a sign-in. It only passes the code on to the app that started it: whoever
 * holds this link may not be the person who did, and `finishLink` is the one that can tell.
 */
export const receiveReturn = Effect.fn("MercadoPago.receiveReturn")(function* receiveReturn(
    ctx: Pick<ActionCtx, "runQuery">,
    request: Request
) {
    const query = new URL(request.url).searchParams;
    const state = query.get("state") ?? "";
    const stateHash = STATE.test(state) ? yield* sha256Hex(state) : null;
    const platform =
        stateHash === null
            ? null
            : yield* Effect.promise(() => ctx.runQuery(internal.mercadopago.startedOn, { stateHash }));
    if (platform === null) {
        return new Response("This sign-in is no longer open. Start again from Outlayr.", {
            headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
            status: 400,
        });
    }
    const code = query.get("code");
    const carried = new URLSearchParams(code ? { code, state } : { error: "denied", state });
    return new Response(null, {
        headers: {
            "Cache-Control": "no-store",
            Location: `${yield* returnUrl(platform).pipe(Effect.orDie)}?${carried}`,
            "Referrer-Policy": "no-referrer",
        },
        status: 302,
    });
});
