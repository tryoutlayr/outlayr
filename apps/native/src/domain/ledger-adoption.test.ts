import { describe, expect, it } from "vite-plus/test";

import { adoptionActions, adoptionPlan, choiceActions, firstPullPending, isDestructiveChoice } from "./ledger-adoption";

describe("adoption plan", () => {
    it("has nothing to reconcile when neither side holds a ledger", () => {
        expect(adoptionPlan("empty", "empty", false)).toBe("fresh");
    });

    it("adopts a ledger built up before the account existed", () => {
        expect(adoptionPlan("populated", "empty", false)).toBe("adopt");
    });

    it("replaces an untouched install with the account's ledger", () => {
        expect(adoptionPlan("empty", "populated", false)).toBe("replace");
    });

    it("asks only when both sides hold a ledger", () => {
        expect(adoptionPlan("populated", "populated", false)).toBe("both");
    });

    it("asks about another account's ledger whatever this account holds", () => {
        expect(adoptionPlan("populated", "empty", true)).toBe("anothers");
        expect(adoptionPlan("populated", "populated", true)).toBe("both-anothers");
    });

    it("defers while the account's ledger cannot be read", () => {
        expect(adoptionPlan("empty", "unknown", false)).toBe("defer");
        expect(adoptionPlan("populated", "unknown", false)).toBe("defer");
    });
});

describe("adoption actions", () => {
    it("does nothing on a fresh pairing", () => {
        expect(adoptionActions("fresh")).toStrictEqual({
            pushLocal: false,
            wipeAccount: false,
            wipeLocal: false,
        });
    });

    it("pushes and destroys nothing when adopting", () => {
        expect(adoptionActions("adopt")).toStrictEqual({
            pushLocal: true,
            wipeAccount: false,
            wipeLocal: false,
        });
    });

    it("keeps the account's ledger by discarding the local replica", () => {
        expect(adoptionActions("replace")).toStrictEqual({
            pushLocal: false,
            wipeAccount: false,
            wipeLocal: true,
        });
    });

    it("has no actions of its own while the choice is unmade", () => {
        expect(adoptionActions("both")).toBeNull();
        expect(adoptionActions("defer")).toBeNull();
    });
});

describe("adoption choice", () => {
    it("destroys nothing when merging", () => {
        expect(isDestructiveChoice("merge")).toBe(false);
        expect(choiceActions("merge")).toStrictEqual({
            pushLocal: true,
            wipeAccount: false,
            wipeLocal: false,
        });
    });

    it("discards the account's rows to keep this device's", () => {
        expect(isDestructiveChoice("keep-local")).toBe(true);
        expect(choiceActions("keep-local")).toStrictEqual({
            pushLocal: true,
            wipeAccount: true,
            wipeLocal: false,
        });
    });

    it("discards this device's rows to keep the account's", () => {
        expect(isDestructiveChoice("keep-account")).toBe(true);
        expect(choiceActions("keep-account")).toStrictEqual({
            pushLocal: false,
            wipeAccount: false,
            wipeLocal: true,
        });
    });
});

describe("first pull", () => {
    const signedInWithSyncOff = {
        adopted: false,
        madeHere: false,
        restoring: false,
        signedIn: true,
        syncedAt: null,
        syncEnabled: false,
        waitingForOptIn: false,
    };

    it.each([
        ["a failed adoption will retry, whatever an older build stamped", { syncedAt: 1 }, true],
        ["syncing for the first time", { adopted: true, syncEnabled: true }, true],
        ["the first pull landed", { adopted: true, syncedAt: 1, syncEnabled: true }, false],
        ["a free account that never said yes to syncing", { waitingForOptIn: true }, false],
        ["sync switched off by hand", { adopted: true }, false],
        [
            "a profile made here whose first sync is still waiting",
            { adopted: true, madeHere: true, syncEnabled: true },
            false,
        ],
        ["signed out", { signedIn: false }, false],
    ])("%s", (_, probe, pending) => {
        expect(firstPullPending({ ...signedInWithSyncOff, ...probe })).toBe(pending);
    });
});
