// @vitest-environment jsdom
import type { PushRow } from "@outlayr/backend/confect/sync";
import { DbClient } from "@tanstack/react-db";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { forgetErased } from "./erasure";
import type { PulledRow } from "./ledger-sync";
import { switchToProfile, removeProfileAndSwitch } from "./profile-switch";
import { reviveProfile } from "./profile-writes";
import { fakeConvex, pulled } from "./test-convex";
import { unsentPrefix } from "./unsent";

const ME = "k57me";
const OTHER = "k57other";
const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";
const SHARED = "7c1f0a52-4d6e-4b83-9a27-3e5d8f1b6c09";

const answers = vi.hoisted(() => ({
    mutation: (_name: string, _args: unknown): Promise<unknown> => Promise.resolve(null),
    query: (_name: string): unknown => null,
}));
vi.mock(import("./convex"), async (original) => ({
    ...(await original()),
    // SAFETY: a fixture; it answers the only two calls made on it.
    convexClient: () =>
        ({
            mutation: (ref: never, args: unknown) => answers.mutation(getFunctionName(ref), args),
            query: async (ref: never) => answers.query(getFunctionName(ref)),
        }) as never,
}));
vi.mock(import("./profile-switch"), () => ({
    removeProfileAndSwitch: vi.fn(() => Promise.resolve()),
    switchToProfile: vi.fn(() => Promise.resolve()),
}));
vi.mock(import("./profile-writes"), async (original) => ({
    ...(await original()),
    reviveProfile: vi.fn(() => Promise.resolve()),
}));

const entry = (localId: string): PushRow => ({
    deletedAt: null,
    fields: { categoryId: "food", amount: 5, currency: "USD", month: 0 },
    localId,
    table: "budgetPlans",
    updatedAt: 9,
});

/** Each its own page: what a page knows of an erase lives as long as it does. */
const openTab = async (profileId: string | null, rows: readonly PulledRow[] = []) => {
    vi.resetModules();
    const [{ ledgerDependencies }, { ledgerCommitter }, { preloadLedger }, { followErasure }, { hearErasure }] =
        await Promise.all([
            import("./db"),
            import("./ledger-committer"),
            import("./ledger-db"),
            import("./erasure"),
            import("./erasure-mark"),
        ]);
    const convex = fakeConvex({ rows });
    const push = vi.fn(convex.mutation);
    const db = new DbClient(ledgerDependencies({ ...convex, mutation: push }, profileId));
    await preloadLedger(db);
    return {
        committer: ledgerCommitter(db, ME),
        hearErasure,
        follow: (at = 1) => {
            void followErasure(at, true, { categoryLabel: String, db, profileName: "Profile", userId: ME });
        },
        push,
    };
};

/** What a closed tab left, for resume() to send. */
const leaveUnsent = (profileId: string | null) =>
    localStorage.setItem(
        `${unsentPrefix(profileId)}left`,
        JSON.stringify({ profileId, rows: [entry("left")], userId: ME })
    );

const server = ({ gone = [], isEmptied = () => true }: { gone?: string[]; isEmptied?: () => boolean } = {}) => {
    answers.query = (name) => {
        if (name === "dataErasure:emptied") {
            return isEmptied() ? [] : null;
        }
        if (name === "sync:currentSeq") {
            return 2;
        }
        return { cursor: 1, hasMore: false, rows: gone.map((id) => pulled("profiles", id, 1, { deletedAt: 5 })) };
    };
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = "";
});

afterEach(() => {
    vi.useRealTimers();
});

test("an erase takes what the browser kept of its ledgers and nothing of the ones that stay", () => {
    const gone = [
        `outlayr.reports.v1:${ME}`,
        `outlayr.importDraft.v1:${ME}:${HOME}`,
        "outlayr.import.moneyManager.v1:mine",
        `outlayr-unsent:${HOME}:a`,
    ];
    const stays = [
        `outlayr.reports.v1:${ME}:${SHARED}`,
        `outlayr.reports.v1:${OTHER}`,
        "outlayr.import.moneyManager.v1:theirs",
        `outlayr-unsent:${SHARED}:a`,
        `outlayr.onboarding.${ME}`,
        "outlayr:transactions-layout",
    ];
    for (const key of [...gone, ...stays]) {
        localStorage.setItem(key, "kept");
    }
    localStorage.setItem(`outlayr.imports.v1:${ME}`, JSON.stringify([{ id: "mine" }]));

    expect(forgetErased(ME, [HOME])).toBe(true);

    expect(Object.keys(localStorage).toSorted()).toStrictEqual(stays.toSorted());
});

test("a page starts over only once the server says the ledgers are empty", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    const { follow } = await openTab(null);
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).not.toHaveBeenCalled();

    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
});

test("a page waits for what is being typed in it, and sends what was saved, before it starts over", async () => {
    server();
    const { committer, follow, push } = await openTab(null);
    const note = document.createElement("input");
    document.body.append(note);
    note.focus();
    note.value = "Lunch";
    committer.commit([entry("since")], { holdMs: 60_000 });
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).not.toHaveBeenCalled();

    note.value = "";
    await vi.advanceTimersByTimeAsync(5000);
    expect(push.mock.calls.flatMap(([, args]) => args.rows.map((row) => row.localId))).toStrictEqual(["since"]);
    expect(switchToProfile).toHaveBeenCalledWith(null);
    expect(push.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(switchToProfile).mock.invocationCallOrder[0] ?? 0);
});

test("a page keeps what was typed while the server was still erasing", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    const { follow } = await openTab(null);
    const [name, other] = [document.createElement("input"), document.createElement("input")];
    document.body.append(name, other);
    follow();
    name.focus();
    name.value = "My report";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    other.focus();
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).not.toHaveBeenCalled();
});

test("a save that had failed before the erase does not hold the page back", async () => {
    server();
    const { committer, follow, push } = await openTab(null);
    push.mockRejectedValueOnce(new Error("refused"));
    committer.commit([entry("before")]);
    await vi.advanceTimersByTimeAsync(100);
    expect(committer.getSnapshot().failed).toBe(1);
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
});

test("a save that fails after the erase holds the page, also when an older change had failed before it", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    leaveUnsent(null);
    const { committer, follow, hearErasure, push } = await openTab(null);
    push.mockRejectedValue(new Error("refused"));
    void committer.resume();
    await vi.advanceTimersByTimeAsync(100);
    follow();
    hearErasure(1);
    committer.commit([entry("since")]);
    await vi.advanceTimersByTimeAsync(100);
    expect(committer.getSnapshot().failed).toBe(2);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).not.toHaveBeenCalled();
});

test("a change that failed between two erases does not hold the page back", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    leaveUnsent(null);
    const { committer, follow, push } = await openTab(null);
    push.mockRejectedValueOnce(new Error("refused"));
    follow(1);
    void committer.resume();
    await vi.advanceTimersByTimeAsync(100);
    expect(committer.getSnapshot().failed).toBe(1);
    follow(2);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
    expect(push).toHaveBeenCalledTimes(1);
});

test("a refused change of a profile the erase left alone can go once the erase is dealt with", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    leaveUnsent(SHARED);
    const { committer, follow, hearErasure, push } = await openTab(SHARED);
    push.mockRejectedValueOnce(new Error("refused"));
    const outcomeOf = async () => {
        const outcomes = committer.resume();
        await vi.advanceTimersByTimeAsync(5000);
        return await outcomes;
    };
    await outcomeOf();
    follow();
    expect(await outcomeOf()).toMatchObject([{ status: "failed" }]);
    expect(push).toHaveBeenCalledTimes(1);

    hearErasure(2);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await outcomeOf()).toMatchObject([{ status: "failed" }]);

    follow(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await outcomeOf()).toStrictEqual([{ status: "saved" }]);
});

test("an erase that comes while the last one is cleaned up after is cleaned up after too", async () => {
    const { follow } = await openTab(SHARED, [pulled("transactions", "shared", 1)]);
    server({ gone: [HOME] });
    const { query } = answers;
    answers.query = (name) => {
        if (name === "sync:pullSinceV2") {
            follow(2);
        }
        return query(name);
    };
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(localStorage.getItem(`outlayr-erased:${ME}`)).toBe("2");
});

test("an erase nobody answered is asked again for the same moment", async () => {
    vi.resetModules();
    const { startErasure } = await import("./erasure");
    let clock = 100;
    const asked: unknown[] = [];
    answers.mutation = (name, args) => {
        if (name === "oriChats:serverTime") {
            clock += 1;
            return Promise.resolve(clock);
        }
        asked.push(args);
        return Promise.race([]);
    };
    for (const _try of [1, 2]) {
        const answer = startErasure(ME, []);
        await vi.advanceTimersByTimeAsync(40_000);
        expect(await answer).toBe("unanswered");
    }
    expect(asked).toMatchObject([{ before: 101 }, { before: 101 }]);
});

test("a page on an erased profile leaves it, unless something was written there since", async () => {
    server({ gone: [HOME] });
    const empty = await openTab(HOME, [pulled("transactions", "old", 1, { deletedAt: 5 })]);
    empty.follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(removeProfileAndSwitch).toHaveBeenCalledWith(HOME);
    expect(reviveProfile).not.toHaveBeenCalled();

    vi.clearAllMocks();
    localStorage.setItem(`outlayr.reports.v1:${ME}:${HOME}`, "kept");
    const used = await openTab(HOME, [pulled("transactions", "since", 1)]);
    used.follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(removeProfileAndSwitch).not.toHaveBeenCalled();
    expect(reviveProfile).toHaveBeenCalledWith(HOME, "Profile", String);
});

test("a page on a shared profile stays on it", async () => {
    server({ gone: [HOME] });
    const { follow } = await openTab(SHARED, [pulled("transactions", "shared", 1)]);
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(removeProfileAndSwitch).not.toHaveBeenCalled();
    expect(switchToProfile).not.toHaveBeenCalled();
    expect(localStorage.getItem(`outlayr-erased:${ME}`)).toBe("1");
});
