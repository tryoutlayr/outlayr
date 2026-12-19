import { decodeCheckoutFailure } from "@outlayr/backend/confect/checkout";
import type { CheckoutOptions } from "@outlayr/backend/confect/checkout";
import { api } from "@outlayr/backend/convex/_generated/api";
import type { OfferId } from "@outlayr/money/pro-catalog";
import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { ConvexError } from "convex/values";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { convexClient, convexUrls } from "./convex";

export const purchaseMutationKey = ["billing", "purchase"] as const;

export function usePurchaseBusy() {
    const mutating = useIsMutating({ mutationKey: purchaseMutationKey });
    const confirming = useIsFetching({ queryKey: ["billing", "confirm"] });
    return mutating > 0 || confirming > 0;
}

export const confirmationOptions = {
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
    retryOnMount: false,
    staleTime: Number.POSITIVE_INFINITY,
} as const;

export const CHECKOUT_CONFIRMED = "confirmed";
export const HELD_STATES: ReadonlySet<string> = new Set(["renews", "trial", "ends", "lifetime"]);

const decodeAnswer = Schema.decodeUnknownOption(
    Schema.Union([
        Schema.Struct({ kind: Schema.Literal("redirect"), url: Schema.String }),
        Schema.Struct({ kind: Schema.Literals(["alreadyPro", "signedOut", "unavailable"]) }),
    ])
);

export async function startCheckout(offer: OfferId, token: string | null, options?: CheckoutOptions) {
    const response = await fetch(`${convexUrls().convexSiteUrl}/billing/checkout`, {
        body: JSON.stringify({ offer, ...options }),
        headers: { Authorization: `Bearer ${token ?? ""}`, "Content-Type": "application/json" },
        method: "POST",
    });
    const body: unknown = await response.json();
    const failure = Option.getOrNull(decodeCheckoutFailure(body));
    if (failure !== null) {
        throw new ConvexError(failure);
    }
    return Option.getOrElse(decodeAnswer(body), () => ({ kind: "unavailable" as const }));
}

/** Every return from Stripe confirms here, so the sale it started is finished exactly once. */
export async function confirmCheckout(sessionId: string) {
    const answer = await convexClient().action(api.billing.confirmCheckout, { sessionId });
    if (answer === "unlocked" || answer === "unpaid") {
        // Loaded on return from Stripe only: the price catalog it reads would otherwise ride into Home's bundle.
        const { finishSale } = await import("./purchase-analytics");
        finishSale(answer === "unlocked" ? "pro" : "unpaid", sessionId);
    }
    return answer;
}
