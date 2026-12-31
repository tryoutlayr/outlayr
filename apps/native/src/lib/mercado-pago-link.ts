import { api } from "@outlayr/backend/convex/_generated/api";
import { ConvexError } from "convex/values";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { translateNow } from "@/i18n/runtime";
import { notifyFailure } from "@/lib/notify";

import { duringHandoff } from "./app-handoff";
import type { CloudError } from "./cloud-error";
import { awaitAnyAccount, cloudAction, cloudMutation } from "./convex";
import { createMercadoPagoFinisher, mercadoPagoReturnUrl, parseMercadoPagoReturn } from "./mercado-pago-return";
import type { MercadoPagoCode, MercadoPagoReturn } from "./mercado-pago-return";

export const MercadoPagoFailureReason = Schema.Literals([
    "accountDeleting",
    "otherAccount",
    "proRequired",
    "signInExpired",
    "signedOut",
    "unavailable",
    "unreachable",
    "failed",
]);
export type MercadoPagoFailureReason = typeof MercadoPagoFailureReason.Type;

export class MercadoPagoLinkError extends Schema.TaggedError<MercadoPagoLinkError>()("MercadoPagoLinkError", {
    cause: Schema.optional(Schema.Defect()),
    reason: MercadoPagoFailureReason,
}) {
    override get message(): string {
        return `Mercado Pago link failed: ${this.reason}`;
    }
}

const CODES = new Map<string, MercadoPagoFailureReason>([
    ["ACCOUNT_DELETING", "accountDeleting"],
    ["MERCADOPAGO_OTHER_ACCOUNT", "otherAccount"],
    ["PRO_REQUIRED", "proRequired"],
    ["MERCADOPAGO_SIGN_IN_EXPIRED", "signInExpired"],
    ["UNAUTHENTICATED", "signedOut"],
    ["MERCADOPAGO_UNAVAILABLE", "unavailable"],
    ["MERCADOPAGO_UNREACHABLE", "unreachable"],
]);

const decodeCode = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

export function mercadoPagoFailureOf(error: CloudError): MercadoPagoLinkError {
    const { cause } = error;
    const reason =
        cause instanceof ConvexError
            ? decodeCode(cause.data).pipe(Option.flatMapNullishOr((data) => CODES.get(data.code)))
            : Option.none();
    return new MercadoPagoLinkError({ cause: error, reason: Option.getOrElse(reason, () => "failed" as const) });
}

const configuredScheme = Constants.expoConfig?.scheme;
export const MERCADO_PAGO_RETURN_URL = mercadoPagoReturnUrl(
    Array.isArray(configuredScheme) ? configuredScheme[0] : configuredScheme
);

export const startMercadoPagoLink = (platform: "ios" | "android") =>
    cloudAction(api.mercadopago.startLink, { platform }).pipe(Effect.mapError(mercadoPagoFailureOf));

export const finishMercadoPagoLink = (input: MercadoPagoCode) =>
    cloudAction(api.mercadopago.finishLink, input).pipe(Effect.mapError(mercadoPagoFailureOf));

export const disconnectMercadoPagoLink = () =>
    cloudMutation(api.mercadopago.disconnect, {}).pipe(Effect.mapError(mercadoPagoFailureOf));

// A return from a killed Android app arrives before auth restores, so wait for the account session first.
const finishOnce = createMercadoPagoFinisher((input) =>
    Effect.runPromise(awaitAnyAccount.pipe(Effect.andThen(finishMercadoPagoLink(input)), Effect.asVoid))
);

export function finishMercadoPagoReturn(result: MercadoPagoReturn): Promise<void> {
    return result.kind === "code" ? finishOnce({ code: result.code, state: result.state }) : Promise.resolve();
}

// Android reports one return twice, to the waiting browser session and as a link. The sheet shows the failure only
// when the session brought it the code; one that ended as dismissed leaves it to the link.
let shownInSheet: string | null = null;

/** Consumes a Mercado Pago callback without logging or routing it. */
export function handOverMercadoPagoReturn(result: MercadoPagoReturn): void {
    if (result.kind !== "code") {
        return;
    }
    void finishMercadoPagoReturn(result).catch((error: MercadoPagoLinkError | Error) => {
        if (shownInSheet === result.state) {
            return;
        }
        const reason = error instanceof MercadoPagoLinkError ? error.reason : "failed";
        notifyFailure({
            body: translateNow(`settings.mercadoPago.error.${reason}`),
            title: translateNow("settings.mercadoPago.linkFailedTitle"),
        });
    });
}

export type MercadoPagoConnectOutcome =
    | { readonly kind: "linked" }
    | { readonly kind: "canceled" }
    | { readonly kind: "failed"; readonly reason: MercadoPagoFailureReason };

export type MercadoPagoDisconnectOutcome =
    | { readonly kind: "disconnected" }
    | { readonly kind: "failed"; readonly reason: MercadoPagoFailureReason };

const connect = Effect.gen(function* connect() {
    const platform = Platform.OS === "ios" ? "ios" : "android";
    const started = yield* startMercadoPagoLink(platform).pipe(Effect.result);
    if (Result.isFailure(started)) {
        return { kind: "failed", reason: started.failure.reason } as const satisfies MercadoPagoConnectOutcome;
    }
    const browser = yield* duringHandoff(
        Effect.tryPromise({
            catch: () => new MercadoPagoLinkError({ reason: "failed" }),
            try: () => WebBrowser.openAuthSessionAsync(started.success.url, MERCADO_PAGO_RETURN_URL),
        })
    ).pipe(Effect.result);
    if (Result.isFailure(browser)) {
        return { kind: "failed", reason: browser.failure.reason } as const satisfies MercadoPagoConnectOutcome;
    }
    if (browser.success.type !== "success") {
        return { kind: "canceled" } as const satisfies MercadoPagoConnectOutcome;
    }
    const parsed = parseMercadoPagoReturn(browser.success.url);
    if (parsed === null || parsed.kind === "canceled") {
        return { kind: "canceled" } as const satisfies MercadoPagoConnectOutcome;
    }
    shownInSheet = parsed.state;
    const finished = yield* Effect.tryPromise({
        catch: (cause) =>
            new MercadoPagoLinkError({
                cause,
                reason: cause instanceof MercadoPagoLinkError ? cause.reason : "failed",
            }),
        try: () => finishMercadoPagoReturn(parsed),
    }).pipe(Effect.result);
    if (Result.isFailure(finished)) {
        return { kind: "failed", reason: finished.failure.reason } as const satisfies MercadoPagoConnectOutcome;
    }
    return { kind: "linked" } as const satisfies MercadoPagoConnectOutcome;
});

export const connectMercadoPago = () =>
    Effect.runPromise(
        connect.pipe(Effect.catchCause(() => Effect.succeed({ kind: "failed", reason: "failed" } as const)))
    );

export const disconnectMercadoPago = Effect.fn("MercadoPago.disconnect")(function* disconnectMercadoPago() {
    const result = yield* disconnectMercadoPagoLink().pipe(Effect.result);
    if (Result.isFailure(result)) {
        return { kind: "failed", reason: result.failure.reason } as const satisfies MercadoPagoDisconnectOutcome;
    }
    return { kind: "disconnected" } as const satisfies MercadoPagoDisconnectOutcome;
});
