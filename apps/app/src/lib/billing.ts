import { decodeCheckoutFailure } from "@outlayr/backend/confect/checkout";
import type { CheckoutOptions } from "@outlayr/backend/confect/checkout";
import type { OfferId } from "@outlayr/money/pro-catalog";
import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { ConvexError } from "convex/values";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { convexUrls } from "./convex";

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
