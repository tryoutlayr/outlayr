import { api } from "@outlayr/backend/convex/_generated/api";
import type { Id } from "@outlayr/backend/convex/_generated/dataModel";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import { profileRegistry } from "@/data/profile-registry";
import type { Database } from "@/db/client";
import type { BankEmailGuide } from "@/domain/bank-email-guide";
import type { BankEmailAnswer } from "@/domain/bank-email-questions";
import { awaitCloudAccount, cloudMutation } from "@/lib/convex";

import { createCommand } from "./atom-command";

/** The guide names the user's banks and Personal is never shared, so it lives there whichever profile is open. */
const saveGuide = (guide: BankEmailGuide | null) => Meta.set(profileRegistry(), "bankEmailGuide", guide);

// The address is already gone by now, so a failed write must not read as the server refusing.
const forgetGuide = Effect.suspend(() => saveGuide(null)).pipe(Effect.ignore);

export const turnOnBankEmailCommand = createCommand({
    /** `consented` only when the user just allowed it. The server goes by the permission it holds otherwise. */
    execute: ({ consented }: { consented: boolean }) =>
        cloudMutation(api.bankEmail.turnOn, consented ? { aiConsent: AI_CONSENT_VERSION } : {}),
    label: "bank-email:turn-on",
});

export const replaceBankEmailAddressCommand = createCommand({
    execute: () =>
        cloudMutation(api.bankEmail.replaceAddress, {}).pipe(
            Effect.tap(({ kind }) => (kind === "creating" ? forgetGuide : Effect.void))
        ),
    label: "bank-email:replace-address",
});

export const resumeBankEmailCommand = createCommand({
    execute: () => cloudMutation(api.bankEmail.setPaused, { paused: false }),
    label: "bank-email:resume",
});

const WITHDRAW_TIMEOUT = "10 seconds";

/** Convex holds a mutation until the phone is back online, so one the user must hear back about gives up instead. */
export const withdrawBankEmailConsentCommand = createCommand({
    execute: (accountId: string) =>
        awaitCloudAccount(accountId).pipe(
            Effect.andThen(cloudMutation(api.bankEmail.withdrawConsent, {})),
            Effect.timeout(WITHDRAW_TIMEOUT)
        ),
    label: "bank-email:withdraw-consent",
});

export const turnOffBankEmailCommand = createCommand({
    execute: (input: { forget: boolean }) =>
        cloudMutation(api.bankEmail.turnOff, input).pipe(Effect.tap(() => forgetGuide)),
    label: "bank-email:turn-off",
});

export const decideBankEmailSenderCommand = createCommand({
    execute: (input: { decision: "allow" | "block"; senderId: Id<"bankEmailSenders"> }) =>
        cloudMutation(api.bankEmail.decideSender, input),
    label: "bank-email:decide-sender",
});

export const answerBankEmailQuestionCommand = createCommand({
    execute: (input: { answer: BankEmailAnswer; id: Id<"emailEntries"> }) =>
        cloudMutation(api.emailFiling.answerMove, input),
    label: "bank-email:answer-question",
});

export const saveBankEmailGuideCommand = createCommand({
    execute: saveGuide,
    label: "bank-email:save-guide",
});

export const keepBankEmailByHandCommand = createCommand({
    execute: (db: Database) => Meta.set(db, "bankEmailByHand", true),
    label: "bank-email:keep-by-hand",
});
