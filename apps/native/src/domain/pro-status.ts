import type { HeldPlan } from "@outlayr/money/pro-catalog";

export type ProStatus =
    | { readonly kind: "lifetime" }
    | { readonly kind: "ends" | "renews" | "trial"; readonly on: Date };

interface ProTerm {
    readonly expirationDateMillis: number | null;
    readonly periodType: string;
    readonly willRenew: boolean;
}

/** A trial the customer cancelled reads as ending, not as a trial: nothing will be charged. */
export function proStatusOf(term: ProTerm | undefined): ProStatus | null {
    if (term === undefined) {
        return null;
    }
    if (term.expirationDateMillis === null) {
        return { kind: "lifetime" };
    }
    const on = new Date(term.expirationDateMillis);
    if (!term.willRenew) {
        return { kind: "ends", on };
    }
    return { kind: term.periodType === "TRIAL" ? "trial" : "renews", on };
}

const STORE_SUBSCRIPTIONS = new Map([
    ["APP_STORE", "https://apps.apple.com/account/subscriptions"],
    ["PLAY_STORE", "https://play.google.com/store/account/subscriptions"],
]);

// The day Pro + Banking took over the product ids Pro had been sold under.
const PRO_RENAMED_AT_MS = Date.UTC(2026, 10, 30);

/** Bought when this plan was still called Pro, so its owner never chose the name they see now. */
export function boughtAsPro(plan: HeldPlan | null, since: Date | null): boolean {
    return plan?.tier === "pro_banking" && since !== null && since.getTime() < PRO_RENAMED_AT_MS;
}

interface BillingTerm {
    readonly billingIssueDetectedAtMillis: number | null;
    readonly store: string;
}

/** RevenueCat clears the issue once a retry charges, so a set date means the store is still retrying the card. */
export function fixPaymentUrlOf(term: BillingTerm | undefined, manageUrl: string | null): string | null {
    if (term?.billingIssueDetectedAtMillis == null) {
        return null;
    }
    return manageUrl ?? STORE_SUBSCRIPTIONS.get(term.store) ?? null;
}

export function dateOf(millis: number | undefined): Date | null {
    return millis === undefined ? null : new Date(millis);
}
