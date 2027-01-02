import { describe, expect, it } from "vite-plus/test";

import { balanceSignInFor, banksScreen, bankTotal, repairFailure, repairTarget } from "./linked-banks";
import type { BankOverviewView, BanksScreenInput, KeptBankAccount, LinkedBankAccount } from "./linked-banks";

function account(overrides: Partial<LinkedBankAccount> = {}): LinkedBankAccount {
    return {
        balance: null,
        balances: false,
        filedSeq: null,
        id: "bank-1" as LinkedBankAccount["id"],
        filesInto: null,
        institution: "Chase",
        kind: "cash",
        last4: "4417",
        linkedAt: 1,
        name: "Checking",
        pendingIds: [],
        provider: "stripe",
        pulledAt: null,
        status: "active",
        transactionsAsOf: null,
        transferLegs: [],
        transferLegsComplete: true,
        ...overrides,
    };
}

function input(overview: Partial<BankOverviewView>, overrides: Partial<BanksScreenInput> = {}): BanksScreenInput {
    return {
        mode: "list",
        overview: {
            kind: "ready",
            overview: { access: "allowed", accounts: [], balancesOpenAt: 0, ...overview },
        },
        bankingReady: true,
        personal: true,
        signedIn: true,
        syncOn: true,
        ...overrides,
    };
}

describe("banksScreen", () => {
    it("hides bank linking before launch, without a linkable provider, or signed out", () => {
        expect(banksScreen(input({ access: "unavailable", accounts: [account()] })).kind).toBe("hidden");
        expect(banksScreen(input({}, { bankingReady: false })).kind).toBe("hidden");
        expect(banksScreen(input({}, { signedIn: false })).kind).toBe("hidden");
    });

    it("keeps linked accounts listed after the plan lapses, with sync off, outside Personal", () => {
        const screen = banksScreen(
            input({ access: "plan", accounts: [account()] }, { personal: false, syncOn: false })
        );
        expect(screen.kind).toBe("list");
    });

    it("shows what is kept after the plan ends, which the plan page would hide with its only delete", () => {
        const kept: KeptBankAccount = {
            deletesAt: 1,
            id: "bank-9" as KeptBankAccount["id"],
            institution: "Chase",
            kind: "cash",
            last4: "4417",
            name: "Checking",
        };
        const lapsed = input({ access: "plan", lapsed: [kept] }, { personal: false, syncOn: false });
        expect(banksScreen(lapsed)).toStrictEqual({ gate: "lapsed", kind: "gate" });
        expect(banksScreen({ ...lapsed, mode: "link" })).toStrictEqual({ gate: "free", kind: "gate" });
        expect(banksScreen(input({ lapsed: [kept] })).kind).toBe("entry");
    });

    it("asks for the plan before sync, and sync before the Personal profile", () => {
        expect(banksScreen(input({ access: "plan" }, { personal: false, syncOn: false }))).toStrictEqual({
            gate: "free",
            kind: "gate",
        });
        expect(banksScreen(input({}, { personal: false, syncOn: false }))).toStrictEqual({
            gate: "sync",
            kind: "gate",
        });
        expect(banksScreen(input({}, { personal: false }))).toStrictEqual({ gate: "personal", kind: "gate" });
    });

    it("opens the link entry from the list even when accounts exist", () => {
        expect(banksScreen(input({ accounts: [account()] }, { mode: "link" }))).toStrictEqual({ kind: "entry" });
        expect(banksScreen(input({ access: "plan", accounts: [account()] }, { mode: "link" })).kind).toBe("gate");
    });
});

describe("balanceSignInFor", () => {
    it("stays quiet when two active accounts file into the ledger account", () => {
        const lacking = account({ filesInto: "checking" });
        const granted = account({ balances: true, filesInto: "checking", id: "bank-2" as LinkedBankAccount["id"] });
        expect(balanceSignInFor(input({ accounts: [lacking, granted] }).overview, "checking")).toBeNull();
        const expired = account({ filesInto: "checking", id: "bank-3" as LinkedBankAccount["id"], status: "relink" });
        expect(balanceSignInFor(input({ accounts: [lacking, expired] }).overview, "checking")).toBe(lacking);
    });
});

describe("repairTarget", () => {
    it("tells a stale repair id from no repair at all", () => {
        const linked = account();
        expect(repairTarget([linked], undefined)).toStrictEqual({ kind: "none" });
        expect(repairTarget([linked], linked.id)).toStrictEqual({ account: linked, kind: "found" });
        expect(repairTarget([linked], "gone")).toStrictEqual({ kind: "missing" });
    });
});

describe("repairFailure", () => {
    const repair = "bank-1" as LinkedBankAccount["id"];
    const added = ["bank-2" as LinkedBankAccount["id"]];

    it("fails an unfixed repair even when the link added another account", () => {
        expect(repairFailure({ added, kind: "linked", repaired: false }, repair)).toBe("unrepaired");
        expect(repairFailure({ added: [], kind: "linked", repaired: false }, repair)).toBe("expired");
        expect(repairFailure({ added, kind: "linked", repaired: true }, repair)).toBeNull();
        expect(repairFailure({ added, kind: "linked", repaired: false }, null)).toBeNull();
        expect(repairFailure({ kind: "failed" }, repair)).toBeNull();
    });
});

describe("bankTotal", () => {
    const holding = (currentMinor: number, asOf = 10, currency = "USD") =>
        account({ balance: { asOf, currency, currentMinor } });

    it("takes what a card owes off the total and dates it by its oldest figure", () => {
        expect(bankTotal([holding(120_480, 20), holding(-31_022, 10)])).toStrictEqual({
            amount: 894.58,
            asOf: 10,
            currency: "USD",
        });
    });

    it("shows no total that would leave an account out or add up two currencies", () => {
        expect(bankTotal([holding(100), account()])).toBeNull();
        expect(bankTotal([holding(100), holding(100, 10, "CAD")])).toBeNull();
        expect(bankTotal([holding(100), { ...holding(100), status: "relink" }])).toBeNull();
        expect(bankTotal([])).toBeNull();
    });

    it("shows no total across figures days apart, where a move between accounts would count twice", () => {
        expect(bankTotal([holding(100, 0), holding(100, 2 * 86_400_000)])).toBeNull();
    });
});
