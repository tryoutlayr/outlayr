import type { RedeemStatus } from "@outlayr/backend/confect/referrals.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import type { TranslationKey } from "@/i18n/catalog";
import { translateNow } from "@/i18n/runtime";
import { cloudAction, cloudMutation, cloudQuery, isCloudAccount, subscribeCloudAuthenticated } from "@/lib/convex";
import { notifyFailure, notifyGift } from "@/lib/notify";
import { reloadProEntitlement } from "@/lib/revenuecat";
import { createCommand } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { fireAtomCommand } from "@/state/use-atom-action";

export type ClaimOutcome = RedeemStatus | "offline";

export const REFUSAL_COPY = {
    hadPro: "referrals.refusal.hadPro",
    invalid: "referrals.refusal.invalid",
    notNew: "referrals.refusal.notNew",
    offline: "referrals.refusal.offline",
    own: "referrals.refusal.own",
    rateLimited: "referrals.refusal.rateLimited",
    signedOut: "referrals.refusal.offline",
    unavailable: "referrals.refusal.unavailable",
    used: "referrals.refusal.used",
} as const satisfies Record<Exclude<ClaimOutcome, "claimed">, TranslationKey>;

export const inviterAtom = Atom.family((code: string) =>
    Atom.make(cloudQuery(api.referrals.inviter, { code })).pipe(Atom.withLabel("referrals:inviter"))
);

export const inviteCodeAtom = Atom.family((_accountId: string) =>
    Atom.make(cloudMutation(api.referrals.ensureCode, {})).pipe(Atom.withLabel("referrals:code"))
);

const claimInvite = Effect.fn("Referrals.claim")(function* claimInvite(code: string) {
    const outcome: ClaimOutcome = yield* cloudAction(api.referrals.redeem, { code }).pipe(
        Effect.catchTags({ CloudError: () => Effect.succeed("offline" as const) })
    );
    if (outcome === "claimed") {
        yield* reloadProEntitlement().pipe(
            Effect.catchTags({
                PurchasesError: (error) => Effect.logWarning("[referrals] Pro refresh after claim failed", error.cause),
            })
        );
    }
    return outcome;
});

export const claimInviteCommand = createCommand({ execute: claimInvite, label: "referrals:claim" });

export const markRewardsSeenCommand = createCommand({
    execute: ({ db, seenAt }: { db: Database; seenAt: number }) => Meta.set(db, "referralRewardSeen", seenAt),
    label: "referrals:mark-seen",
});

/** Where a claimed month is confirmed: on the account page while it is in front, in a notice from anywhere else. */
export const claimConfirmationAtom = Atom.make<"notice" | "account" | "confirmed">("notice").pipe(
    Atom.keepAlive,
    Atom.withLabel("referrals:claim-confirmation")
);

export function confirmClaimOnAccount(): void {
    appAtomRegistry.set(claimConfirmationAtom, "confirmed");
}

const moveConfirmation = (next: "notice" | "account") =>
    appAtomRegistry.update(claimConfirmationAtom, (now) => (now === "confirmed" ? now : next));

/** A focus effect for the account page. A confirmation outlives a page opened on top of it. */
export function holdClaimConfirmation(): () => void {
    moveConfirmation("account");
    return () => moveConfirmation("notice");
}

/** For when the account page itself is left, so a later visit does not say it again. */
export function endClaimConfirmation(): void {
    appAtomRegistry.set(claimConfirmationAtom, "notice");
}

function announceClaim(outcome: ClaimOutcome): void {
    if (outcome === "claimed") {
        if (appAtomRegistry.get(claimConfirmationAtom) !== "notice") {
            confirmClaimOnAccount();
            return;
        }
        notifyGift({ title: translateNow("referrals.claim.claimed") });
        return;
    }
    notifyFailure({ title: translateNow(REFUSAL_COPY[outcome]) });
}

let stopWaiting: (() => void) | null = null;

export function cancelPendingClaim(): void {
    stopWaiting?.();
    stopWaiting = null;
}

function claimInBackground(code: string): void {
    fireAtomCommand(appAtomRegistry, claimInviteCommand, code, {
        onSuccess: (outcome) => {
            if (outcome === "offline" || outcome === "signedOut" || outcome === "unavailable") {
                notifyFailure({
                    actionLabel: translateNow("common.retry"),
                    onActionPress: () => claimInBackground(code),
                    title: translateNow(REFUSAL_COPY[outcome]),
                });
                return;
            }
            announceClaim(outcome);
        },
    });
}

export function claimOnceSignedIn(code: string): void {
    cancelPendingClaim();
    const unsubscribe = subscribeCloudAuthenticated(() => {
        if (!isCloudAccount()) {
            return;
        }
        unsubscribe();
        stopWaiting = null;
        claimInBackground(code);
    });
    stopWaiting = unsubscribe;
}
