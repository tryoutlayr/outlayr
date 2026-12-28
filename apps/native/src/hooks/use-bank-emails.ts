import { api } from "@outlayr/backend/convex/_generated/api";
import { useQueries } from "convex/react";

import type { BankEmailMessage, BankEmailSender, BankEmailState } from "@/domain/bank-email";
import type { BankEmailQuestion } from "@/domain/bank-email-questions";
import type { BankEmailSource } from "@/domain/bank-email-review";
import { activeProfileId } from "@/lib/active-profile";
import { useAuthSession } from "@/lib/auth-session";
import { cloudRuntime } from "@/lib/cloud-runtime";
import { useCloudAccount } from "@/lib/convex";

const SETUP_REQUEST = { setup: { args: {}, query: api.bankEmail.setup } };
const MAIL_REQUEST = {
    recent: { args: {}, query: api.bankEmail.recent },
    senders: { args: {}, query: api.bankEmail.senders },
};
const QUESTIONS_REQUEST = { questions: { args: {}, query: api.emailFiling.moveQuestions } };
const SOURCES_REQUEST = { sources: { args: {}, query: api.emailFiling.sources } };
const NO_REQUEST = {};

// Emails file into Personal, so another profile has neither their entries nor their accounts, and its members no
// business seeing them.
const inPersonal = () => activeProfileId() === undefined;

const SIGNED_OUT: BankEmailState = { kind: "signedOut" };
const NO_MAIL: BankMail = { loaded: false, recent: [], senders: [] };
const NO_QUESTIONS: readonly BankEmailQuestion[] = [];
const NO_SOURCES: readonly BankEmailSource[] = [];

export interface BankMail {
    readonly loaded: boolean;
    readonly recent: readonly BankEmailMessage[];
    readonly senders: readonly BankEmailSender[];
}

function useConvexSetup(): BankEmailState {
    const signedIn = useCloudAccount();
    const { accountId } = useAuthSession();
    const result: BankEmailState | Error | undefined = useQueries(signedIn ? SETUP_REQUEST : NO_REQUEST).setup;
    // A cold start holds the account before Convex accepts it, and offline it never does. That is not signed out.
    if (!signedIn) {
        return accountId === null ? SIGNED_OUT : { kind: "loading" };
    }
    if (result instanceof Error) {
        return { kind: "error" };
    }
    return result ?? { kind: "loading" };
}

function useConvexMail(): BankMail {
    const signedIn = useCloudAccount();
    const result = useQueries(signedIn ? MAIL_REQUEST : NO_REQUEST);
    const recent: readonly BankEmailMessage[] | Error | undefined = result.recent;
    const senders: readonly BankEmailSender[] | Error | undefined = result.senders;
    if (recent === undefined || recent instanceof Error || senders === undefined || senders instanceof Error) {
        return NO_MAIL;
    }
    return { loaded: true, recent, senders };
}

function useConvexQuestions(): readonly BankEmailQuestion[] {
    const signedIn = useCloudAccount();
    const result: readonly BankEmailQuestion[] | Error | undefined = useQueries(
        signedIn && inPersonal() ? QUESTIONS_REQUEST : NO_REQUEST
    ).questions;
    return result === undefined || result instanceof Error ? NO_QUESTIONS : result;
}

/** Empty while offline or loading: nothing may wait on it. */
function useConvexSources(): readonly BankEmailSource[] {
    const signedIn = useCloudAccount();
    const result: readonly BankEmailSource[] | Error | undefined = useQueries(
        signedIn && inPersonal() ? SOURCES_REQUEST : NO_REQUEST
    ).sources;
    return result === undefined || result instanceof Error ? NO_SOURCES : result;
}

// Builds without a cloud runtime mount no Convex provider, and useQueries throws without one even when empty.
export const useBankEmailSetup = cloudRuntime === null ? () => SIGNED_OUT : useConvexSetup;
export function useBankEmailsOn() {
    const setup = useBankEmailSetup();
    return setup.kind === "on" && setup.paused === null;
}
export const useBankMail = cloudRuntime === null ? () => NO_MAIL : useConvexMail;
export const useBankEmailQuestions = cloudRuntime === null ? () => NO_QUESTIONS : useConvexQuestions;
/** Money an email reported that is not in the ledger yet, so no entry stands for it in a review list. */
export const useHeldBankEmails = () => useBankEmailQuestions().filter((question) => question.entryId === null);
export const useBankEmailSources = cloudRuntime === null ? () => NO_SOURCES : useConvexSources;
