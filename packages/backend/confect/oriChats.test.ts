/// <reference types="vite/client" />

import type { ModelMessage } from "@tanstack/ai";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import schema from "../convex/schema";
import { oriPersistence } from "./oriChats.persistence";
import { asIdentity, seedAuthUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");

const THREAD = "thread-1";
const ORI_TABLES = ["oriChats", "oriChatRows", "oriChatChanges", "oriChatRuns", "oriChatDrains"] as const;

const broughtBy = ({ content }: ModelMessage) => {
    const text = typeof content === "string" ? content : "";
    return {
        changeIds: text.match(/change-\d+/gu) ?? [],
        installments: text === "installments",
        name: text.startsWith("shop: ") ? text.slice(6) : null,
    };
};

const said = (id: string, content: ModelMessage["content"]): ModelMessage => ({ content, id, role: "user" });
const answered = (id: string, content: string): ModelMessage => ({ content, id, role: "assistant" });

const ASKED = said("u1", "twenty at Netflix and five for coffee");
const PROPOSED = answered("a1", "change-1 change-2");

async function person(t: TestConvex<typeof schema>) {
    const identity = await seedAuthUser(t);
    // SAFETY: convex-test calls the same functions with the same arguments; it only types inline handlers on top.
    const ctx = { runMutation: t.mutation, runQuery: t.query } as Pick<ActionCtx, "runMutation" | "runQuery">;
    const request = () => oriPersistence(ctx, identity.userId, broughtBy).stores;
    return {
        app: asIdentity(t, identity),
        request,
        /** One request of the route, up to the question being saved. */
        async ask(runId: string, ...messages: ModelMessage[]) {
            const stores = request();
            await stores.runs.createOrResume({ runId, startedAt: Date.now(), threadId: THREAD });
            await stores.messages.loadThread(THREAD);
            await stores.messages.saveThread(THREAD, messages);
            return stores;
        },
        userId: identity.userId,
    };
}

const stored = (t: TestConvex<typeof schema>) =>
    t.run(async (ctx) => (await Promise.all(ORI_TABLES.map((table) => ctx.db.query(table).collect()))).flat());

describe("Ori's saved chats", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("another person holding the thread id can't read, change or delete the chat", async () => {
        const t = convexTest(schema, modules);
        const owner = await person(t);
        const stranger = await person(t);
        const { messages } = await owner.ask("run-1", ASKED);
        await messages.saveThread(THREAD, [ASKED, PROPOSED]);

        await expect(stranger.app.query(api.oriChats.get, { threadId: THREAD })).resolves.toBeNull();
        await expect(stranger.app.query(api.oriChats.latest, {})).resolves.toBeNull();
        await expect(stranger.request().messages.loadThread(THREAD)).resolves.toStrictEqual([]);
        await expect(stranger.request().runs.get("run-1")).resolves.toBeNull();
        await expect(stranger.request().runs.findActiveRun(THREAD)).resolves.toBeNull();
        await expect(
            stranger.app.mutation(api.oriChats.reportOutcomes, {
                outcomes: [{ changeId: "change-1", outcome: "dropped" }],
                threadId: THREAD,
            })
        ).resolves.toBe("gone");
        await stranger.ask("run-1", said("u1", "mine"));
        await stranger.app.mutation(api.oriChats.remove, { threadId: THREAD });
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        await expect(owner.request().messages.loadThread(THREAD)).resolves.toStrictEqual([ASKED, PROPOSED]);
        await expect(owner.app.query(api.oriChats.get, { threadId: THREAD })).resolves.toMatchObject({
            outcomes: [],
            title: "twenty at Netflix and five for coffee",
            waiting: 2,
        });
        await expect(owner.request().runs.findActiveRun(THREAD)).resolves.toMatchObject({ runId: "run-1" });
    });

    it("a saved change is never waiting again, whatever order its reports arrive in", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        const { messages } = await ask("run-1", ASKED);
        const report = (changeId: string, outcome: "dropped" | "saved" | "undone", rowIds?: string[]) =>
            app.mutation(api.oriChats.reportOutcomes, { outcomes: [{ changeId, outcome, rowIds }], threadId: THREAD });

        await messages.saveThread(THREAD, [ASKED, PROPOSED]);
        await expect(report("change-1", "saved", ["row-1"])).resolves.toBe("recorded");
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ saved: 1, waiting: 1 });
        await report("change-1", "dropped");
        await report("change-1", "saved", ["row-1"]);

        // The next answer repeats both changes under the same ids.
        await ask("run-2", ASKED, PROPOSED, said("u2", "the coffee was six"), answered("a2", "change-1 change-2"));
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ saved: 1, waiting: 1 });
        const reopened = await request().messages.loadThread(THREAD);
        expect(reopened.map((message) => message.metadata?.["ori"]?.outcomes)).toStrictEqual([
            undefined,
            { "change-1": "saved" },
            undefined,
            { "change-1": "saved" },
        ]);
        expect(JSON.stringify(reopened)).not.toContain("row-1");

        await report("change-1", "undone");
        await report("change-1", "saved", ["row-1"]);
        await expect(app.query(api.oriChats.get, { threadId: THREAD })).resolves.toMatchObject({
            outcomes: [{ changeId: "change-1", outcome: "undone", rowIds: ["row-1"] }],
            saved: 0,
            waiting: 1,
        });

        // The route drops a change the answer replaced, then the phone reports it had saved it offline.
        await report("change-2", "dropped");
        await report("change-2", "saved");
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ saved: 1, waiting: 0 });
    });

    it.each(["remove", "forgetUser"] as const)(
        "%s leaves nothing, and a reply under way can't undo it",
        async (how) => {
            const t = convexTest(schema, modules);
            const owner = await person(t);
            const other = await person(t);
            await other.ask("run-1", ASKED);
            const kept = await stored(t);

            const writing = await owner.ask("run-1", ASKED);
            await writing.activities.saveActivities(THREAD, [
                { activityType: "lookup", content: { of: "Netflix" }, id: "act-1", index: 1 },
            ]);
            await writing.messages.saveThread(THREAD, [ASKED, PROPOSED]);
            // Began just before the delete and has not read the chat yet.
            const starting = owner.request();
            await starting.runs.createOrResume({ runId: "run-2", startedAt: Date.now(), threadId: THREAD });

            await (how === "remove"
                ? owner.app.mutation(api.oriChats.remove, { threadId: THREAD })
                : t.mutation(internal.oriChats.forgetUser, { userId: owner.userId }));
            for (const [runId, stores] of [
                ["run-1", writing],
                ["run-2", starting],
            ] as const) {
                await stores.messages.loadThread(THREAD);
                await stores.messages.saveThread(THREAD, [ASKED, PROPOSED, said("u2", "and a taxi")]);
                await stores.runs.update(runId, { finishedAt: Date.now(), status: "completed" });
                await stores.activities.saveActivities(THREAD, []);
            }
            await t.finishAllScheduledFunctions(vi.runAllTimers);

            await expect(stored(t)).resolves.toStrictEqual(kept);
        }
    );

    it("trying a failed reply again can't bring back a chat deleted meanwhile", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        const failed = await ask("run-1", ASKED);
        await failed.runs.update("run-1", { status: "failed" });

        const again = request();
        await again.runs.createOrResume({ runId: "run-1", startedAt: Date.now(), threadId: THREAD });
        await app.mutation(api.oriChats.remove, { threadId: THREAD });
        await again.runs.update("run-1", { status: "running" });
        await again.messages.loadThread(THREAD);
        await again.messages.saveThread(THREAD, [ASKED]);
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        await expect(stored(t)).resolves.toStrictEqual([]);
    });

    it("a deleted chat's reply tried again can't write into the chat that took its thread id", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        const failed = await ask("run-1", ASKED);
        await failed.runs.update("run-1", { status: "failed" });
        await app.mutation(api.oriChats.remove, { threadId: THREAD });
        const fresh = said("u9", "a new start");
        await ask("run-2", fresh);

        const again = request();
        await again.messages.loadThread(THREAD);
        await again.runs.createOrResume({ runId: "run-1", startedAt: Date.now(), threadId: THREAD });
        await again.messages.saveThread(THREAD, [fresh, ASKED]);

        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual([fresh]);
    });

    it("erasing a deleted chat leaves the runs of the one that took its thread id", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        await ask("run-1", ASKED);
        await app.mutation(api.oriChats.remove, { threadId: THREAD });
        await ask("run-2", said("u9", "a new start"));
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        await expect(request().runs.findActiveRun(THREAD)).resolves.toMatchObject({ runId: "run-2" });
        await expect(request().messages.loadThread(THREAD)).resolves.toHaveLength(1);
    });

    it("a chat too big to erase in one transaction is still erased whole", async () => {
        const t = convexTest({ modules, schema, transactionLimits: true });
        const { app, ask } = await person(t);
        await ask("run-1", ASKED);
        const rowIds = Array.from({ length: 1000 }, () => "r".repeat(200));
        for (const batch of [0, 1]) {
            await t.run(async (ctx) => {
                for (const { _id: chatId } of await ctx.db.query("oriChats").collect()) {
                    await Promise.all(
                        Array.from({ length: 50 }, (_, index) =>
                            ctx.db.insert("oriChatChanges", {
                                changeId: `change-${batch}-${index}`,
                                chatId,
                                outcome: "saved",
                                rowIds,
                            })
                        )
                    );
                }
            });
        }

        await app.mutation(api.oriChats.remove, { threadId: THREAD });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        await expect(
            Promise.all(ORI_TABLES.map((table) => t.run((ctx) => ctx.db.query(table).first())))
        ).resolves.toStrictEqual(ORI_TABLES.map(() => null));
    });

    it("an erase that stopped half way is finished later", async () => {
        const t = convexTest(schema, modules);
        const { app, ask } = await person(t);
        await ask("run-1", ASKED);
        await app.mutation(api.oriChats.remove, { threadId: THREAD });
        await t.run(async (ctx) => {
            const jobs = await ctx.db.system.query("_scheduled_functions").collect();
            await Promise.all(jobs.map(({ _id }) => ctx.scheduler.cancel(_id)));
        });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        await expect(stored(t)).resolves.not.toStrictEqual([]);

        await t.mutation(internal.oriChats.resumeDrains, {});
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        await expect(stored(t)).resolves.toStrictEqual([]);
    });

    it("two replies at once: the second to save is refused, and the first keeps its turn", async () => {
        const t = convexTest(schema, modules);
        const { ask, request } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        const [one, other] = [request(), request()];
        await one.messages.loadThread(THREAD);
        await one.runs.createOrResume({ runId: "run-2", startedAt: Date.now(), threadId: THREAD });
        await other.messages.loadThread(THREAD);
        await other.runs.createOrResume({ runId: "run-3", startedAt: Date.now(), threadId: THREAD });

        const first = [ASKED, PROPOSED, said("u2", "a taxi"), answered("a2", "change-3")];
        const second = [ASKED, PROPOSED, said("u3", "the rent"), answered("a3", "change-4")];
        await one.messages.saveThread(THREAD, first);
        await expect(other.messages.saveThread(THREAD, second.slice(0, 3))).rejects.toThrow("Another reply");
        // The library ignores a failed first save and tries again with the finished answer.
        await expect(other.messages.saveThread(THREAD, second)).rejects.toThrow("Another reply");

        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual(first);
    });

    it("erasing all of them late takes what began before, however many, and leaves what began since", async () => {
        const t = convexTest({ modules, schema, transactionLimits: true });
        const owner = await person(t);
        const other = await person(t);
        const open = async (request: typeof owner.request, threadId: string) => {
            const stores = request();
            await stores.runs.createOrResume({ runId: threadId, startedAt: Date.now(), threadId });
            await stores.messages.loadThread(threadId);
            await stores.messages.saveThread(threadId, [ASKED]);
            return stores;
        };
        for (let index = 0; index < 25; index += 1) {
            await open(owner.request, `old-${index}`);
        }
        const writing = await open(owner.request, "written");
        await open(other.request, "old-1");
        vi.advanceTimersByTime(1000);
        const before = await owner.app.mutation(api.oriChats.serverTime, {});
        vi.advanceTimersByTime(1000);
        await open(owner.request, "new");

        const erase = () => owner.app.mutation(api.oriChats.removeAll, { before, userId: owner.userId });
        await expect(erase()).resolves.toBeFalsy();
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        await expect(erase()).resolves.toBeTruthy();
        await writing.messages.saveThread("written", [ASKED, PROPOSED]);
        await writing.runs.update("written", { finishedAt: Date.now(), status: "completed" });
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        const threads = await t.run(async (ctx) =>
            (await ctx.db.query("oriChats").collect()).map(({ threadId, userId }) => [threadId, userId])
        );
        expect(threads.toSorted()).toStrictEqual([
            ["new", owner.userId],
            ["old-1", other.userId],
        ]);
        await expect(stored(t)).resolves.toHaveLength(6);
        await expect(owner.request().messages.loadThread("new")).resolves.toStrictEqual([ASKED]);
    });

    it("an outcome is only kept for a change the chat proposed", async () => {
        const t = convexTest(schema, modules);
        const { app, ask } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        const outcomes = ["change-9", "change-1"].map((changeId) => ({ changeId, outcome: "saved" as const }));

        await expect(app.mutation(api.oriChats.reportOutcomes, { outcomes, threadId: THREAD })).resolves.toBe(
            "unknown"
        );
        await expect(app.query(api.oriChats.get, { threadId: THREAD })).resolves.toMatchObject({
            outcomes: [{ changeId: "change-1", outcome: "saved" }],
            saved: 1,
            waiting: 1,
        });
    });

    it("an answer cut to be written again takes its waiting changes with it, not its saved ones", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        await app.mutation(api.oriChats.reportOutcomes, {
            outcomes: [{ changeId: "change-1", outcome: "saved" }],
            threadId: THREAD,
        });
        const again = await ask("run-2", ASKED);
        await again.runs.update("run-2", { status: "failed" });
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ saved: 1, waiting: 0 });

        await t.finishAllScheduledFunctions(vi.runAllTimers);
        await ask("run-3", ASKED, PROPOSED);
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ saved: 1, waiting: 1 });
        const reopened = await request().messages.loadThread(THREAD);
        expect(reopened.at(-1)?.metadata).toStrictEqual({ ori: { outcomes: { "change-1": "saved" } } });
    });

    it("a reply the person stopped is told apart from one that broke, also after a reload", async () => {
        const t = convexTest(schema, modules);
        const { ask, request, userId } = await person(t);
        const cut = async (runId: string, ...messages: ModelMessage[]) => {
            const { runs } = await ask(runId, ...messages);
            const messageId = messages.at(-1)?.id ?? "";
            await t.mutation(internal.oriChats.noteStop, { messageId, runId, userId });
            await runs.update(runId, { finishedAt: Date.now(), status: "aborted" });
        };
        const [broke, stopped] = [said("u1", "Taxi 5"), said("u2", "Coffee 4")];
        await cut("run-1", broke);
        await t.mutation(internal.oriStreamLog.cancel, { runId: "run-2", userId });
        await cut("run-2", broke, stopped);

        const reopened = await request().messages.loadThread(THREAD);
        expect(reopened.map(({ metadata }) => metadata?.["ori"]?.stopped)).toStrictEqual([undefined, true]);
    });

    it("a photo of installments counts once its form is saved, and names the chat", async () => {
        const t = convexTest(schema, modules);
        const { app, ask } = await person(t);
        await ask("run-1", said("u1", "[image]"), answered("a1", "installments"));
        const chat = () => app.query(api.oriChats.latest, {});
        await expect(chat()).resolves.toMatchObject({ about: "installments", saved: 0, title: null, waiting: 1 });

        await app.mutation(api.oriChats.reportOutcomes, {
            outcomes: [{ changeId: "u1", outcome: "saved", rowIds: ["row-1"] }],
            threadId: THREAD,
        });
        await expect(chat()).resolves.toMatchObject({ saved: 1, waiting: 0 });
    });

    it("a chat of only photos is called what the first one was of", async () => {
        const t = convexTest(schema, modules);
        const { app, ask } = await person(t);
        await ask("run-1", said("u1", "[image]"), answered("a1", "shop: Supermax"));
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ title: "Supermax" });
    });

    it("what the model thought reaches no table", async () => {
        const t = convexTest(schema, modules);
        const { ask } = await person(t);
        await ask("run-1", said("u1", "Taxi 5"), {
            ...answered("a1", "Taxi"),
            structuredOutput: {
                data: { miss: null },
                raw: "{}",
                reasoning: "thought-in-the-answer",
                status: "complete",
                type: "structured-output",
            },
            thinking: [{ content: "thought-out-loud", signature: "signed" }],
        });
        expect(JSON.stringify(await stored(t))).not.toMatch(/thought-|signed/u);
    });

    it("no photo or recording reaches a table, and the message remembers it had one", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        const bytes = "QUJD".repeat(600);
        const url = `data:image/jpeg;base64,${bytes}`;
        const photo = { source: { mimeType: "image/jpeg", type: "data", value: bytes }, type: "image" } as const;
        const clip = { source: { mimeType: "audio/m4a", type: "data", value: bytes }, type: "audio" } as const;
        const stores = await ask(
            "run-1",
            said("u1", [photo]),
            said("u2", [{ content: "and this", type: "text" }, clip]),
            {
                content: [photo, { content: url, type: "text" }],
                id: "t1",
                // Too short to tell from a word by its looks.
                metadata: { preview: "R0lGODlhAQABAAAAACw=", raw: new Uint8Array(2000).fill(65), rowIds: ["row-1"] },
                role: "tool",
                toolCallId: "call-1",
            },
            {
                ...answered("a1", `see ${url}`),
                structuredOutput: {
                    data: { image: bytes },
                    raw: JSON.stringify({ image: url }),
                    status: "complete",
                    type: "structured-output",
                },
            }
        );
        await stores.activities.saveActivities(THREAD, [
            { activityType: "photo", content: { photo, thumbnail: url }, id: "act-1", index: 0 },
        ]);
        await stores.runs.update("run-1", { error: { message: `bad input ${url}` }, status: "failed" });

        const everything = JSON.stringify(await stored(t));
        expect(everything).not.toContain("QUJDQUJD");
        expect(everything).not.toContain("65,");
        expect(everything).not.toContain("R0lGODlh");
        expect(everything).not.toContain("row-1");
        const [first, second] = await request().messages.loadThread(THREAD);
        expect(first).toMatchObject({ content: "[image]", metadata: { ori: { media: ["image"] } } });
        expect(second).toMatchObject({
            content: [{ content: "and this", type: "text" }],
            metadata: { ori: { media: ["audio"] } },
        });
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ title: "and this" });
    });
});
