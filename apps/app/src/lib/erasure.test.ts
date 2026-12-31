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
import type { Unsent } from "./unsent";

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
    const [
        { ledgerDependencies },
        { ledgerCommitter },
        { preloadLedger },
        { followErasure, startErasure },
        { hearErasure },
    ] = await Promise.all([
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
        startErasure,
    };
};

/** What a closed tab left, for resume() to send. */
const leaveUnsent = (profileId: string | null, more: Partial<Unsent> = {}) =>
    localStorage.setItem(
        `${unsentPrefix(profileId)}left`,
        JSON.stringify({ profileId, rows: [entry("left")], userId: ME, ...more } satisfies Unsent)
    );

/** What the next load of this browser can still send. */
const kept = () =>
    Object.keys(localStorage)
        .filter((key) => key.startsWith("outlayr-unsent:"))
        // SAFETY: only a committer writes these.
        .flatMap((key) => (JSON.parse(localStorage.getItem(key) ?? "") as { rows: PushRow[] }).rows)
        .map((row) => row.localId);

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
    ];
    const stays = [
        `outlayr.reports.v1:${ME}:${SHARED}`,
        `outlayr.reports.v1:${OTHER}`,
        "outlayr.import.moneyManager.v1:theirs",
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
    expect(kept()).toStrictEqual([]);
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
    expect(kept()).toStrictEqual([]);
});

test("a refused change of a profile the erase left alone can go once the erase is dealt with", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    leaveUnsent(SHARED);
    const { committer, follow, hearErasure, push } = await openTab(SHARED);
    push.mockRejectedValueOnce(new Error("refused"));
    const outcomeOf = async () => {
        const outcomes = committer.retry();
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

test("a save that fails before the page follows the erase it heard of is there after the reload", async () => {
    server();
    const { committer, follow, hearErasure, push } = await openTab(null);
    push.mockRejectedValueOnce(new Error("refused"));
    hearErasure(1);
    committer.commit([entry("since")]);
    await vi.advanceTimersByTimeAsync(100);
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
    expect(kept()).toStrictEqual(["since"]);
});

test("a save that fails while the page is already on its way out is there after the reload", async () => {
    server();
    const { committer, follow, push } = await openTab(null);
    push.mockRejectedValueOnce(new Error("refused"));
    vi.mocked(switchToProfile).mockImplementationOnce(async () => {
        await committer.commit([entry("since")]).settled;
    });
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
    expect(kept()).toStrictEqual(["since"]);
});

test("a second erase that is still being asked for does not let the first one restart the page", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    const { follow, startErasure } = await openTab(null);
    follow();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "alertdialog");
    document.body.append(dialog);
    answers.mutation = () => Promise.race([]);
    const asked = startErasure(ME, []);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(await asked).toBe("refused");
    dialog.remove();
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
});

test("a save that keeps failing after the erase does not hold the page back, and is there after the reload", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    const { committer, follow, push } = await openTab(null);
    push.mockRejectedValue(new Error("refused"));
    follow();
    committer.commit([entry("since")]);
    await vi.advanceTimersByTimeAsync(100);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(switchToProfile).toHaveBeenCalledWith(null);
    expect(kept()).toStrictEqual(["since"]);
});

test("a page stays on an erased profile for a save that failed there since", async () => {
    let isEmptied = false;
    server({ gone: [HOME], isEmptied: () => isEmptied });
    const { committer, follow, push } = await openTab(HOME, [pulled("transactions", "old", 1, { deletedAt: 5 })]);
    push.mockRejectedValue(new Error("refused"));
    follow();
    committer.commit([entry("since")]);
    await vi.advanceTimersByTimeAsync(100);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(removeProfileAndSwitch).not.toHaveBeenCalled();
    expect(reviveProfile).toHaveBeenCalledWith(HOME, "Profile", String);
    expect(kept()).toStrictEqual(["since"]);
});

test("a save that fails while an erased profile is being left keeps the page there", async () => {
    server({ gone: [HOME] });
    const { committer, follow, push } = await openTab(HOME, [pulled("transactions", "old", 1, { deletedAt: 5 })]);
    push.mockRejectedValue(new Error("refused"));
    const { query } = answers;
    answers.query = (name) => {
        if (name === "sync:currentSeq") {
            committer.commit([entry("since")]);
        }
        return query(name);
    };
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(removeProfileAndSwitch).not.toHaveBeenCalled();
    expect(kept()).toStrictEqual(["since"]);
});

test("a save from before the erase that fails after it is gone for good, also once the page has reloaded", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    const { committer, follow, push } = await openTab(null);
    push.mockRejectedValue(new Error("refused"));
    committer.commit([entry("before")], { holdMs: 1000 });
    follow();
    await vi.advanceTimersByTimeAsync(2000);
    expect(push).toHaveBeenCalledTimes(1);
    expect(kept()).toStrictEqual([]);

    const reloaded = await openTab(null);
    isEmptied = true;
    reloaded.follow();
    void reloaded.committer.retry();
    await vi.advanceTimersByTimeAsync(5000);
    expect(reloaded.push).not.toHaveBeenCalled();
});

test("an edit of what the erase took is not kept when it fails", async () => {
    server({ isEmptied: () => false });
    const { committer, follow, push } = await openTab(null, [pulled("budgetPlans", "old", 1)]);
    push.mockRejectedValue(new Error("refused"));
    follow();
    committer.commit([entry("old")]);
    await vi.advanceTimersByTimeAsync(100);
    expect(push).toHaveBeenCalledTimes(1);
    expect(kept()).toStrictEqual([]);
});

test("an edit that fails is kept for an entry that was itself made after the erase", async () => {
    server({ isEmptied: () => false });
    const { committer, follow, push } = await openTab(null);
    follow();
    await committer.commit([entry("since")]).settled;
    push.mockRejectedValue(new Error("refused"));
    committer.commit([{ ...entry("since"), updatedAt: 10 }]);
    await vi.advanceTimersByTimeAsync(100);
    expect(kept()).toStrictEqual(["since"]);
});

test("a second tab's clean-up does not free what an erased profile that stayed had from before the erase", async () => {
    server({ gone: [HOME] });
    leaveUnsent(HOME);
    (await openTab(HOME, [pulled("transactions", "since", 1)])).follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(reviveProfile).toHaveBeenCalledTimes(1);
    leaveUnsent(HOME, { refused: true });

    server();
    (await openTab(null)).follow();
    await vi.advanceTimersByTimeAsync(5000);
    const { committer, push } = await openTab(HOME);
    expect(await committer.retry()).toStrictEqual([]);
    expect(push).not.toHaveBeenCalled();
});

test("a change stored late in a profile the erase spared can still go after it is refused", async () => {
    server({ gone: [HOME] });
    (await openTab(null)).follow();
    await vi.advanceTimersByTimeAsync(5000);
    leaveUnsent(SHARED, { madeAfter: 0, refused: true });
    const { committer } = await openTab(SHARED);
    expect(committer.refused()).toHaveLength(1);
    const outcomes = committer.retry();
    await vi.advanceTimersByTimeAsync(100);
    expect(await outcomes).toStrictEqual([{ status: "saved" }]);
});

test("what one tab stored before the erase is not sent by another, nor after a reload in the middle", async () => {
    let isEmptied = false;
    server({ isEmptied: () => isEmptied });
    leaveUnsent(null, { refused: true });
    const [first, second] = [await openTab(null), await openTab(null)];
    first.follow();
    second.hearErasure(1);
    expect(second.committer.refused()).toStrictEqual([]);
    expect(await second.committer.retry()).toMatchObject([{ status: "failed" }]);
    isEmptied = true;
    await vi.advanceTimersByTimeAsync(5000);

    // As a tab that wrote it back after the first one had cleaned up.
    leaveUnsent(null, { refused: true });
    const reloaded = await openTab(null);
    expect(reloaded.committer.refused()).toStrictEqual([]);
    expect(await reloaded.committer.retry()).toStrictEqual([]);
    expect(kept()).toStrictEqual([]);
    for (const { push } of [first, second, reloaded]) {
        expect(push).not.toHaveBeenCalled();
    }
});

test("a save that failed after one erase does not outlive the next", async () => {
    server();
    leaveUnsent(null, { madeAfter: 1, refused: true });
    const { follow, push } = await openTab(null);
    follow(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(kept()).toStrictEqual([]);
    expect(push).not.toHaveBeenCalled();
});

test("a save that fails while the copies of an erased profile are cleared keeps the page there", async () => {
    server({ gone: [HOME] });
    const { committer, follow, push } = await openTab(HOME, [pulled("transactions", "old", 1, { deletedAt: 5 })]);
    push.mockRejectedValue(new Error("refused"));
    vi.stubGlobal("cookieStore", {
        delete: async () => {
            await committer.commit([entry("since")]).settled;
        },
    });
    follow();
    await vi.advanceTimersByTimeAsync(5000);
    vi.unstubAllGlobals();
    expect(removeProfileAndSwitch).not.toHaveBeenCalled();
    expect(reviveProfile).toHaveBeenCalledTimes(1);
    expect(new Set(kept())).toStrictEqual(new Set(["since"]));
});

test("a tab elsewhere leaves a save made since on an erased profile for the tab that has it open", async () => {
    server({ gone: [HOME] });
    leaveUnsent(HOME, { madeAfter: 1, refused: true });
    (await openTab(null)).follow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(kept()).toStrictEqual(["left"]);

    (await openTab(null)).follow(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(kept()).toStrictEqual([]);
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
