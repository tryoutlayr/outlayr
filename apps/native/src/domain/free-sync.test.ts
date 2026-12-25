import { describe, expect, it } from "vite-plus/test";

import { freeSyncSheetDue, saidYesToFreeSync } from "./free-sync";

const base = {
    accountId: "acct-1",
    acknowledged: false,
    confirmedFree: true,
    optedIn: false,
    regionCode: "DE",
    syncEnabled: false,
};

describe("freeSyncSheetDue", () => {
    it.each([
        { due: true, name: "a free account on an EEA device", probe: {} },
        { due: true, name: "a free account in the UK", probe: { regionCode: "GB" } },
        { due: false, name: "signed out", probe: { accountId: null } },
        { due: false, name: "Pro", probe: { confirmedFree: false } },
        { due: false, name: "outside the EEA and UK", probe: { regionCode: "US" } },
        { due: false, name: "already syncing", probe: { syncEnabled: true } },
        { due: false, name: "already opted in", probe: { optedIn: true } },
        { due: false, name: "already seen", probe: { acknowledged: true } },
    ])("asks only when $name", ({ due, probe }) => {
        expect(freeSyncSheetDue({ ...base, ...probe })).toBe(due);
    });
});

describe("saidYesToFreeSync", () => {
    it.each([
        { adoptedAccount: null, name: "this account's yes", optIn: "acct-1", said: true },
        { adoptedAccount: "acct-0", name: "the previous account's yes", optIn: "acct-0", said: false },
        { adoptedAccount: "acct-1", name: "an older build's yes on this account's ledger", optIn: "true", said: true },
        { adoptedAccount: "acct-0", name: "an older build's yes on another ledger", optIn: "true", said: false },
    ])("reads $name as $said", ({ adoptedAccount, optIn, said }) => {
        expect(saidYesToFreeSync(optIn, { accountId: "acct-1", adoptedAccount })).toBe(said);
    });
});
