import type { BankEmailSetup } from "@outlayr/backend/confect/bankEmail.spec";
import { domainOf, knownBank } from "@outlayr/backend/confect/lib/bankEmailSender";
import type { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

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

export const isQuiet = (message: BankEmailMessage): message is QuietMessage & BankEmailMessage =>
    message.status !== "filed" && message.status !== "held" && message.status !== "matched";

export const hasLanded = (message: BankEmailMessage) => !isQuiet(message);

/** The first email a rule sent after the guide began to wait for it. */
export const firstAutomatic = (
    messages: readonly BankEmailMessage[],
    senders: readonly BankEmailSender[],
    since: number
) =>
    messages.findLast(
        (message) => message.receivedAt > since && hasLanded(message) && !forwardedByHand(message, senders)
    ) ?? null;
