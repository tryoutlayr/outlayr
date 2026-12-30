import { KNOWN_DOMAINS } from "@outlayr/backend/confect/lib/bankEmailSender";

/** Whose logo to show. Apart from `bank-emails`, or every ledger page would load the setup guide's rules. */
export const bankDomain = (bank: string) =>
    Object.entries(KNOWN_DOMAINS).find(([, name]) => name === bank)?.[0] ?? null;
