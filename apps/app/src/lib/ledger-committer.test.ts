import type { PushRow } from "@outlayr/backend/confect/sync";
import { DbClient } from "@tanstack/react-db";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ledgerDependencies } from "./db";
import { ledgerCommitter } from "./ledger-committer";
import { ledgerBooks, preloadLedger } from "./ledger-db";
import { settingsRows } from "./ledger-write";
import type { LedgerPusher } from "./ledger-write";
import { readSync, watchSync } from "./sync-status";
import { fakeConvex } from "./test-convex";
import { forgetLedger, stopUnsentWrites, unsentPrefix } from "./unsent";
import type { Unsent } from "./unsent";

const HOLD_MS = 60_000;
const answered = { accepted: 1, nextSeq: 1, skipped: 0, superseded: 0 };
const PROFILE_WORK = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";

const entry = (localId: string): PushRow => ({
    deletedAt: null,
    fields: {
        accountId: null,
        amount: 0,
        amountUsd: null,
        categoryId: null,
        currency: "USD",
        customColor: null,
        date: 0,
        day: 0,
        details: null,
        emoji: null,
        exchangeRate: null,
        exchangeRateType: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        income: false,
        month: 0,
        note: localId,
        onceRecurring: false,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: 0,
    },
    localId,
    table: "transactions",
    updatedAt: 1,
});

const plan = (localId: string): PushRow => ({
    deletedAt: 1,
    fields: { amount: null, categoryId: "food", currency: null, month: 0 },
    localId,
    table: "budgetPlans",
    updatedAt: 1,
});

type Push = LedgerPusher["mutation"];

const unanswered: Push = () => Promise.race([]);

const openTab = async (push: Push, profileId: string | null = null) => {
    const db = new DbClient(ledgerDependencies(fakeConvex({ push }), profileId));
    await preloadLedger(db);
    return db;
};

const saved = (db: DbClient) => JSON.stringify(db.dehydrate().collections);

const turn = () =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
    });

const shown = (db: DbClient) => ledgerBooks(db).transactions.map((row) => row.localId);

const sentIds = (push: Push) => vi.mocked(push).mock.calls.map(([, args]) => args.rows.map((row) => row.localId));

interface Options {
    ifAvailable?: boolean;
}

type Task = (lock: { name: string } | null) => unknown;

const memory = new Map<string, string>();

const storeRefused = (id: string) =>
    localStorage.setItem(
        `${unsentPrefix(null)}${id}`,
        JSON.stringify({ profileId: null, refused: true, rows: [entry(id)], userId: "owner" } satisfies Unsent)
    );

/** Web Locks as two tabs of one browser share them. */
function fakeLocks() {
    const taken = new Map<string, Promise<unknown>>();
    const request = (name: string, ...rest: [Options, Task] | [Task]): Promise<unknown> => {
        const [options, task] = rest.length === 1 ? [{}, rest[0]] : rest;
        const before = taken.get(name);
        if (before && options.ifAvailable) {
            return Promise.resolve(task(null));
        }
        const run = (before ?? Promise.resolve()).then(() => task({ name }));
        taken.set(name, run);
        return run.finally(() => {
            if (taken.get(name) === run) {
                taken.delete(name);
            }
        });
    };
    return { locks: { request } };
}

type Client = Parameters<typeof watchSync>[0];

const setOnline = (isWebSocketConnected: boolean) =>
    watchSync({
        // SAFETY: a fixture; the push only waits on whether the socket is up.
        connectionState: () =>
            ({ inflightMutations: 0, isWebSocketConnected }) as ReturnType<Client["connectionState"]>,
        subscribeToConnectionState: () => () => undefined,
    });

const storedRows = () => [...memory.keys()].filter((key) => key.startsWith("outlayr-unsent:"));

describe("ledger committer", () => {
    beforeEach(() => {
        memory.clear();
        const storage = {
            getItem: (key: string) => memory.get(key) ?? null,
            removeItem: (key: string) => memory.delete(key),
            setItem: (key: string, value: string) => memory.set(key, value),
        };
        vi.stubGlobal(
            "localStorage",
            new Proxy(storage, {
                getOwnPropertyDescriptor: (_target, key) =>
                    memory.has(String(key)) ? { configurable: true, enumerable: true, value: "" } : undefined,
                ownKeys: () => [...memory.keys()],
            })
        );
        vi.stubGlobal("window", new EventTarget());
        vi.stubGlobal("navigator", fakeLocks());
    });

    it("sends on the next load what a closed tab left unsent", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        expect(storedRows()).toHaveLength(1);

        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const committer = ledgerCommitter(await openTab(push), "owner");
        committer.resume();
        await vi.waitFor(() => expect(storedRows()).toHaveLength(0));

        expect(sentIds(push)).toStrictEqual([["a"]]);
    });

    it("keeps both in-flight choices for reload and shows the latest setting immediately", async () => {
        const db = await openTab(unanswered);
        const committer = ledgerCommitter(db, "owner");
        committer.commit(settingsRows({ firstWeekday: "1" }, 1));
        committer.commit(settingsRows({ firstWeekday: "2" }, 2));
        expect(ledgerBooks(db).appMeta).toMatchObject([{ key: "firstWeekday", value: "2" }]);
        expect(storedRows()).toHaveLength(2);

        const reopened = await openTab(unanswered);
        ledgerCommitter(reopened, "owner").resume();
        expect(ledgerBooks(reopened).appMeta).toMatchObject([{ key: "firstWeekday", value: "2" }]);
    });

    it("keeps a later setting when the first push fails", async () => {
        const convex = fakeConvex();
        const first = Promise.withResolvers<Awaited<ReturnType<Push>>>();
        const second = Promise.withResolvers<undefined>();
        const push: Push = async (ref, args) => {
            if (args.rows[0]?.updatedAt === 1) {
                return first.promise;
            }
            await second.promise;
            return convex.mutation(ref, args);
        };
        const db = new DbClient(ledgerDependencies({ ...convex, mutation: push }));
        await preloadLedger(db);
        const committer = ledgerCommitter(db, "owner");
        const earlier = committer.commit(settingsRows({ firstWeekday: "1" }, 1));
        const later = committer.commit(settingsRows({ firstWeekday: "2" }, 2));
        first.reject(new Error("refused"));
        expect((await earlier.settled).status).toBe("failed");
        second.resolve(undefined);
        expect((await later.settled).status).toBe("saved");
        expect(ledgerBooks(db).appMeta).toMatchObject([{ key: "firstWeekday", value: "2" }]);
    });

    it("drops another account's unsent rows without sending them", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);

        const push = vi.fn<Push>(() => Promise.resolve(answered));
        ledgerCommitter(await openTab(push), "someone-else").resume();

        expect(storedRows()).toHaveLength(0);
        expect(push).not.toHaveBeenCalled();
    });

    it("keeps one profile's unsent rows out of another profile", async () => {
        const closed = await openTab(unanswered, PROFILE_WORK);
        ledgerCommitter(closed, "owner").commit([entry("work")]);

        const push = vi.fn<Push>(() => Promise.resolve(answered));
        ledgerCommitter(await openTab(push), "owner").resume();

        expect(push).not.toHaveBeenCalled();
        expect(storedRows()).toHaveLength(1);

        ledgerCommitter(await openTab(push, PROFILE_WORK), "owner").resume();
        await vi.waitFor(() => expect(storedRows()).toHaveLength(0));

        expect(sentIds(push)).toStrictEqual([["work"]]);
    });

    it("stores nothing for a signed-out page", async () => {
        const db = await openTab(unanswered);
        ledgerCommitter(db, undefined).commit([entry("a")]);

        expect(shown(db)).toStrictEqual(["a"]);
        expect(storedRows()).toHaveLength(0);
    });

    it("undoes a held commit: the rows leave the screen and are never pushed", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const db = await openTab(push);
        const held = ledgerCommitter(db, "owner").commit([entry("a")], { holdMs: HOLD_MS });
        expect(shown(db)).toStrictEqual(["a"]);

        expect(held.undo()).toBe(true);

        expect(shown(db)).toStrictEqual([]);
        expect(await held.flush()).toStrictEqual({ status: "undone" });
        expect(push).not.toHaveBeenCalled();
        expect(storedRows()).toHaveLength(0);
    });

    it("cannot undo once the push has started", async () => {
        const db = await openTab(unanswered);
        const held = ledgerCommitter(db, "owner").commit([entry("a")], { holdMs: HOLD_MS });
        void held.flush();

        expect(held.undo()).toBe(false);
        expect(shown(db)).toStrictEqual(["a"]);
    });

    it("leaves no shown row and no stored rows when the push is rejected", async () => {
        const db = await openTab(() => Promise.reject(new Error("refused")));
        const committer = ledgerCommitter(db, "owner");

        const outcome = await committer.commit([entry("a")]).settled;

        expect(outcome.status).toBe("failed");
        expect(shown(db)).toStrictEqual([]);
        expect(storedRows()).toHaveLength(0);
        expect(committer.getSnapshot()).toStrictEqual({ failed: 1, held: 0, sending: 0 });
    });

    it("treats a null push as a refusal: the row rolls back and the commit fails", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(null));
        const db = await openTab(push);
        const committer = ledgerCommitter(db, "owner");

        const outcome = await committer.commit([entry("a")]).settled;

        expect(outcome.status).toBe("failed");
        expect(shown(db)).toStrictEqual([]);
        expect(committer.getSnapshot()).toStrictEqual({ failed: 1, held: 0, sending: 0 });
    });

    it("keeps superseded edits from earlier batches and clears them on the next clean commit", async () => {
        const db = await openTab((_, { rows }) => {
            const lost = rows.filter((row) => row.localId.startsWith("older")).length;
            return Promise.resolve({ accepted: rows.length - lost, nextSeq: 1, skipped: lost, superseded: lost });
        });
        const committer = ledgerCommitter(db, "owner");
        const rows = [
            entry("older-a"),
            ...Array.from({ length: 100 }, (_, index) => entry(`row-${index}`)),
            entry("older-b"),
        ];

        expect(await committer.commit(rows).settled).toMatchObject({ status: "saved", superseded: 2 });
        expect(readSync().lastSuperseded).toBe(2);
        await committer.commit([entry("clean")]).settled;
        expect(readSync().lastSuperseded).toBe(0);
    });

    it("reports a failed commit only once the batches the server took are in the ledger", async () => {
        const server = fakeConvex();
        let calls = 0;
        const push: Push = (...args) => {
            calls += 1;
            if (calls > 1) {
                return Promise.reject(new Error("refused"));
            }
            server.quiet();
            return server.mutation(...args);
        };
        const db = new DbClient(ledgerDependencies({ ...server, mutation: push }, null));
        await preloadLedger(db);
        const commit = ledgerCommitter(db, "owner").commit(
            Array.from({ length: 101 }, (_, index) => entry(`row-${index}`))
        );
        let reported = false;
        void commit.settled.then(() => {
            reported = true;
        });

        await turn();
        expect(reported).toBe(false);

        server.speak();
        expect((await commit.settled).status).toBe("failed");
        expect(shown(db)).toHaveLength(100);
    });

    it("stores and pushes a held commit when the page goes away", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const held = ledgerCommitter(await openTab(push), "owner").commit([entry("a")], { holdMs: HOLD_MS });
        expect(storedRows()).toHaveLength(0);

        window.dispatchEvent(new Event("pagehide"));

        expect(storedRows()).toHaveLength(1);
        expect(sentIds(push)).toStrictEqual([["a"]]);
        expect(await held.settled).toStrictEqual({ status: "saved" });
    });

    it("flushes every held commit before a leave", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const committer = ledgerCommitter(await openTab(push), "owner");
        committer.commit([entry("a")], { holdMs: HOLD_MS });
        expect(storedRows()).toHaveLength(0);

        expect(await committer.flushAll()).toBe(true);
        expect(sentIds(push)).toStrictEqual([["a"]]);
        expect(storedRows()).toHaveLength(0);
    });

    it("says a write failed so a leave does not revoke access first", async () => {
        const committer = ledgerCommitter(await openTab(() => Promise.reject(new Error("refused"))), "owner");
        committer.commit([entry("a")], { holdMs: HOLD_MS });

        expect(await committer.flushAll()).toBe(false);
    });

    it("lets a leave through once a failed commit has already rolled back", async () => {
        const committer = ledgerCommitter(await openTab(() => Promise.reject(new Error("refused"))), "owner");

        expect(await committer.commit([entry("a")]).settled).toMatchObject({ status: "failed" });
        expect(committer.getSnapshot()).toStrictEqual({ failed: 1, held: 0, sending: 0 });
        expect(await committer.flushAll()).toBe(true);
    });

    it("reverts rows added to a held commit with the same undo", async () => {
        const db = await openTab(unanswered);
        const held = ledgerCommitter(db, "owner").commit([entry("a")], { holdMs: HOLD_MS });

        expect(held.add([entry("b")])).toBe(true);
        expect(shown(db).toSorted()).toStrictEqual(["a", "b"]);
        held.undo();

        expect(shown(db)).toStrictEqual([]);
    });

    it("pushes rows of a table the web never shows", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const committer = ledgerCommitter(await openTab(push), "owner");

        expect(await committer.commit([plan("p")]).settled).toStrictEqual({ status: "saved" });

        expect(sentIds(push)).toStrictEqual([["p"]]);
    });

    it("keeps unsent rows out of the saved copy, so a reload and resume() cannot apply them twice", async () => {
        const db = await openTab(unanswered);
        ledgerCommitter(db, "owner").commit([entry("a")]);

        expect(shown(db)).toStrictEqual(["a"]);
        expect(saved(db)).not.toContain('"localId":"a"');
    });

    it("finishes a commit only once the pushed row is in the table", async () => {
        const convex = fakeConvex();
        const db = new DbClient(ledgerDependencies(convex));
        await preloadLedger(db);
        convex.quiet();
        const finished = vi.fn<() => void>();
        const commit = ledgerCommitter(db, "owner").commit([entry("a")]);
        void commit.settled.then(finished);
        await vi.waitFor(() => expect(storedRows()).toHaveLength(0));
        await turn();
        expect(finished).not.toHaveBeenCalled();
        expect(saved(db)).not.toContain('"localId":"a"');

        convex.speak();

        expect(await commit.settled).toStrictEqual({ status: "saved" });
        expect(saved(db)).toContain('"localId":"a"');
        expect(shown(db)).toStrictEqual(["a"]);
    });

    it("shows a closed tab's unsent rows at once on a server-seeded page, and sends them once", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        const seed = closed.dehydrate();
        const convex = fakeConvex();
        const push = vi.spyOn(convex, "mutation");
        convex.quiet();
        const db = new DbClient(ledgerDependencies(convex));
        db.hydrate({ collections: seed.collections });
        const loaded = preloadLedger(db);
        const committer = ledgerCommitter(db, "owner");

        committer.resume();
        committer.resume();
        expect(shown(db)).toStrictEqual(["a"]);
        expect(push).not.toHaveBeenCalled();
        convex.speak();
        await loaded;
        await vi.waitFor(() => expect(committer.getSnapshot().sending).toBe(0));

        expect(sentIds(push)).toStrictEqual([["a"]]);
        expect(shown(db)).toStrictEqual(["a"]);
        expect(storedRows()).toHaveLength(0);
    });

    it("keeps what the server refused through reloads, and sends it again only when asked", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        const refusing = vi.fn<Push>(() => Promise.reject(new Error("Refused")));
        await ledgerCommitter(await openTab(refusing), "owner").resume();

        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const committer = ledgerCommitter(await openTab(push), "owner");
        expect(await committer.resume()).toStrictEqual([]);
        expect(push).not.toHaveBeenCalled();
        expect(committer.refused()).toHaveLength(1);

        expect(await committer.retry()).toStrictEqual([{ status: "saved" }]);
        // With the time it was written: by that, the server keeps out what an erase in between covered.
        expect(vi.mocked(push).mock.calls.map(([, { rows }]) => rows)).toStrictEqual([[entry("a")]]);
        expect(committer.refused()).toStrictEqual([]);
        expect(await committer.retry()).toStrictEqual([]);
    });

    it("drops the refused changes the person was asked about, and none that came later or is being sent", async () => {
        for (const id of ["asked", "sending"]) {
            storeRefused(id);
        }
        const push = vi.fn<Push>((_mutation, { rows }) =>
            rows[0]?.localId === "sending" ? Promise.race([]) : Promise.resolve(answered)
        );
        const [here, elsewhere] = [
            ledgerCommitter(await openTab(push), "owner"),
            ledgerCommitter(await openTab(push), "owner"),
        ];
        const asked = here.refused();
        memory.delete(`${unsentPrefix(null)}asked`);
        void elsewhere.retry();
        await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        storeRefused("asked");
        storeRefused("later");

        await here.discard(asked);

        expect(storedRows().map((key) => key.split(":").at(-1))).toStrictEqual(["sending", "later"]);
    });

    it("leaves a change alone that another tab has asked for again, while that one waits to be in sync", async () => {
        storeRefused("a");
        const convex = fakeConvex();
        convex.quiet();
        const waiting = new DbClient(ledgerDependencies(convex));
        const loaded = preloadLedger(waiting);
        const push = vi.spyOn(convex, "mutation");
        const outcomes = ledgerCommitter(waiting, "owner").retry();
        await turn();
        const other = ledgerCommitter(await openTab(unanswered), "owner");

        await other.discard(other.refused());

        expect(storedRows()).toHaveLength(1);
        convex.speak();
        await loaded;
        expect(await outcomes).toStrictEqual([{ status: "saved" }]);
        expect(push).toHaveBeenCalledTimes(1);
    });

    it("counts a refused change until the server has taken it, also while it is on its way", async () => {
        storeRefused("a");
        const reply = Promise.withResolvers<typeof answered>();
        const committer = ledgerCommitter(await openTab(() => reply.promise), "owner");
        const outcomes = committer.retry();
        await turn();
        expect(committer.refused()).toHaveLength(1);
        reply.resolve(answered);
        await outcomes;
        expect(committer.refused()).toHaveLength(0);
    });

    it("never sends in one tab what another one dropped, nor sends it twice when both ask", async () => {
        storeRefused("a");
        const reply = Promise.withResolvers<typeof answered>();
        const push = vi.fn<Push>(() => reply.promise);
        const [first, second] = [
            ledgerCommitter(await openTab(push), "owner"),
            ledgerCommitter(await openTab(push), "owner"),
        ];
        const both = Promise.all([first.retry(), second.retry()]);
        await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        await turn();
        reply.resolve(answered);
        expect((await both).flat()).toStrictEqual([{ status: "saved" }]);
        expect(push).toHaveBeenCalledTimes(1);

        storeRefused("b");
        const [asked] = [first.refused()];
        const dropped = first.discard(asked);
        const sent = second.retry();
        await dropped;
        expect(await sent).toStrictEqual([]);
        expect(push).toHaveBeenCalledTimes(1);
        expect(storedRows()).toHaveLength(0);
    });

    it("sends by itself in one tab nothing that was refused in another while it waited, unless asked to", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        const reply = Promise.withResolvers<typeof answered>();
        const first = ledgerCommitter(await openTab(() => reply.promise), "owner").resume();
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const [loaded, pressed] = [
            ledgerCommitter(await openTab(push), "owner"),
            ledgerCommitter(await openTab(push), "owner"),
        ];
        const byItself = loaded.resume();
        reply.reject(new Error("Refused"));

        expect(await first).toMatchObject([{ status: "failed" }]);
        expect(await byItself).toStrictEqual([]);
        expect(push).not.toHaveBeenCalled();
        expect(loaded.refused()).toHaveLength(1);

        const again = Promise.withResolvers<typeof answered>();
        memory.clear();
        ledgerCommitter(closed, "owner").commit([entry("b")]);
        void ledgerCommitter(await openTab(() => again.promise), "owner").resume();
        void pressed.resume();
        const asked = pressed.retry();
        again.reject(new Error("Refused"));

        expect(await asked).toStrictEqual([{ status: "saved" }]);
        expect(sentIds(push)).toStrictEqual([["b"]]);
    });

    it("does not send on reconnecting what an erase took while the socket was down", async () => {
        for (const id of ["taken", "marked"]) {
            storeRefused(id);
        }
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const committer = ledgerCommitter(await openTab(push), "owner");
        setOnline(false);
        const outcomes = committer.retry();
        await turn();
        memory.delete(`${unsentPrefix(null)}taken`);
        memory.set("outlayr-erased:owner", "5");
        setOnline(true);

        expect(await outcomes).toStrictEqual([]);
        expect(push).not.toHaveBeenCalled();
    });

    it("tells the server whose change it is, so a new sign-in on the same page cannot take it", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        await ledgerCommitter(await openTab(push), "owner").commit([entry("a")]).settled;

        expect(vi.mocked(push).mock.calls.map(([, { accountId }]) => accountId)).toStrictEqual(["owner"]);
    });

    it("never sends one account's refused change for the next one to sign in on the same page", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        push.mockRejectedValueOnce(new Error("Refused"));
        const page = await openTab(push);
        await ledgerCommitter(page, "owner").resume();

        expect(await ledgerCommitter(page, "someone-else").retry()).toStrictEqual([]);
        expect(push).toHaveBeenCalledTimes(1);
    });

    it("makes a second resume wait for the replay the first one has on its way", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        const reply = Promise.withResolvers<typeof answered>();
        const push = vi.fn<Push>(() => reply.promise);
        const committer = ledgerCommitter(await openTab(push), "owner");

        void committer.resume();
        const second = committer.resume();
        await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        reply.reject(new Error("Refused"));

        expect(await second).toMatchObject([{ status: "failed" }]);
        expect(push).toHaveBeenCalledTimes(1);
    });

    it("keeps unsent rows for a later load when the server refuses this one", async () => {
        const closed = await openTab(unanswered);
        ledgerCommitter(closed, "owner").commit([entry("a")]);
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const db = new DbClient(ledgerDependencies(fakeConvex({ push, refusal: new ConvexError("Pro is required") })));
        const loaded = preloadLedger(db);
        const committer = ledgerCommitter(db, "owner");

        committer.resume();
        await expect(loaded).rejects.toBeInstanceOf(ConvexError);
        await vi.waitFor(() => expect(committer.getSnapshot().sending).toBe(0));

        expect(push).not.toHaveBeenCalled();
        expect(storedRows()).toHaveLength(1);
        expect(committer.getSnapshot()).toStrictEqual({ failed: 0, held: 0, sending: 0 });
    });

    it("still sends a commit after sign-out forgets the ledger", async () => {
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        const committer = ledgerCommitter(await openTab(push), "owner");
        await forgetLedger();

        expect(await committer.commit([entry("a")]).settled).toStrictEqual({ status: "saved" });

        expect(sentIds(push)).toStrictEqual([["a"]]);
    });

    it("stops sending for a profile whose removal has started", async () => {
        // Written by hand: the test before this one signed out, and a page that did stores nothing more.
        const left = { profileId: null, rows: [entry("refused")], userId: "owner" };
        localStorage.setItem(`${unsentPrefix(null)}left`, JSON.stringify(left));
        const push = vi.fn<Push>(() => Promise.resolve(answered));
        push.mockRejectedValueOnce(new Error("Refused"));
        const committer = ledgerCommitter(await openTab(push), "owner");
        await committer.resume();
        stopUnsentWrites();

        expect(await committer.commit([entry("a")]).settled).toStrictEqual({ status: "undone" });
        expect(await committer.retry()).toStrictEqual([{ status: "undone" }]);

        expect(sentIds(push)).toStrictEqual([["refused"]]);
    });
});
