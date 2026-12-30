import type { BankEmailSetup } from "@outlayr/backend/confect/bankEmail.spec";
import { domainOf, knownBank } from "@outlayr/backend/confect/lib/bankEmailSender";
import type { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

import type { BankEmailGuide } from "./bank-email-guide";

type SetupView = typeof BankEmailSetup.Type;

export type BankEmailOn = Extract<SetupView, { kind: "on" }>;
export type BankEmailMessage = FunctionReturnType<typeof api.bankEmail.recent>[number];
export type BankEmailSender = FunctionReturnType<typeof api.bankEmail.senders>[number];

export type BankEmailState = SetupView | { kind: "error" } | { kind: "loading" } | { kind: "signedOut" };

/** The bank's name, else the domain the user has to recognize. */
export const senderName = (sender: string) => knownBank(sender) ?? domainOf(sender);

// `recent` never says how an email came in. Only the user's own address files without being a bank or a decided sender.
export const forwardedByHand = (message: BankEmailMessage, senders: readonly BankEmailSender[]) =>
    message.sender !== null &&
    message.status !== "unverified" &&
    knownBank(message.sender) === null &&
    !senders.some((known) => known.sender === message.sender);

/** A subdomain counts, as it does for the banks the server knows. */
const isFromAny = (sender: string, domains: readonly string[]) => {
    const from = domainOf(sender);
    return domains.some((domain) => from === domain || from.endsWith(`.${domain}`));
};

const LIMIT_MS = 24 * 60 * 60 * 1000;

/** The server keeps the note after the day is over, so anything accepted since then clears it. */
export const atDailyLimit = (setup: BankEmailOn, messages: readonly BankEmailMessage[], now: number) => {
    const at = setup.overLimitAt;
    return (
        at !== null &&
        now - at < LIMIT_MS &&
        !messages.some((message) => message.receivedAt > at && message.status !== "overLimit")
    );
};

type Landed = "filed" | "held" | "matched";

/** An email that changed nothing in the ledger. */
export type QuietMessage = Omit<BankEmailMessage, "status"> & { status: Exclude<BankEmailMessage["status"], Landed> };

export const hasLanded = ({ status }: Pick<BankEmailMessage, "status">) =>
    status === "filed" || status === "held" || status === "matched";

export const isQuiet = (message: BankEmailMessage): message is QuietMessage & BankEmailMessage => !hasLanded(message);

/** The first email this guide's own rule sent after the guide began to wait. Another rule's alert proves nothing. */
export const firstAutomatic = <Message extends Pick<BankEmailMessage, "receivedAt" | "sender" | "status">>(
    messages: readonly Message[],
    guide: BankEmailGuide
) =>
    messages.findLast(
        (message) =>
            message.sender !== null &&
            message.receivedAt > guide.at &&
            hasLanded(message) &&
            isFromAny(message.sender, guide.senders)
    ) ?? null;
