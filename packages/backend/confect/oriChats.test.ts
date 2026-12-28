/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { AnswerAdapter } from "@outlayr/ai/answer";
import { chat, toServerSentEventsResponse } from "@tanstack/ai";
import type { ModelMessage } from "@tanstack/ai";
import { withPersistence } from "@tanstack/ai-persistence";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";
import schema from "../convex/schema";
import { onlyStored, replyLog } from "./lib/oriCapture";
import { oriPersistence, questionOf } from "./oriChats.persistence";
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

const lastAsked = (messages: readonly ModelMessage[]) => messages.findLast(({ role }) => role === "user")?.id ?? "";

async function person(t: TestConvex<typeof schema>) {
    const identity = await seedAuthUser(t);
    const { userId } = identity;
    const app = asIdentity(t, identity);
    // SAFETY: convex-test calls the same functions with the same arguments; it only types inline handlers on top.
    const ctx = { runMutation: t.mutation, runQuery: t.query } as Pick<ActionCtx, "runMutation" | "runQuery">;
    const accept = (
        runId: string,
        messageId: string,
        threadId = THREAD,
        {
            profileId = null,
            question = said(messageId, messageId),
        }: { profileId?: string | null; question?: ModelMessage } = {}
    ) =>
        t.mutation(internal.oriChats.accept, {
            ...questionOf(question, broughtBy),
            messageId,
            profileId,
            runId,
            threadId,
            userId,
        });
    /** One request of the route whose message was accepted, and its run. */
    const open = async (runId: string, messageId: string, threadId = THREAD, question?: ModelMessage) => {
        const accepted = await accept(runId, messageId, threadId, { question });
        if (accepted.status !== "accepted") {
            throw new Error(accepted.status);
        }
        const { answered: land, stores } = oriPersistence(ctx, userId, broughtBy, accepted);
        const finish = async (messages: ModelMessage[], useful = true) => {
            land({ dropped: [], useful });
            await stores.messages.saveThread(threadId, messages);
        };
        return { ...stores, finish, run: accepted.run };
    };
    return {
        accept,
        app,
        /** The same up to the question being saved, or to the answer when that is the last message. */
        async ask(runId: string, ...messages: ModelMessage[]) {
            const stores = await open(
                runId,
                lastAsked(messages),
                THREAD,
                messages.findLast(({ role }) => role === "user")
            );
            await stores.messages.loadThread(THREAD);
            await (messages.at(-1)?.role === "assistant"
                ? stores.finish(messages)
                : stores.messages.saveThread(THREAD, messages));
            return stores;
        },
        ctx,
        /** Reserves the capture of an accepted message, as a person without Pro. */
        admit: (run: Id<"oriChatRuns">) => app.mutation(internal.oriChats.admit, { run }),
        latest: () => app.query(api.oriChats.latest, { profileId: null }),
        open,
        request: () => oriPersistence(ctx, userId, broughtBy).stores,
        userId,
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

    it("a photo gets as far as the model with no more than the phone sends", async () => {
        const { app } = await person(convexTest(schema, modules));
        const send = async (runId: string, content: unknown) => {
            const response = await app.fetch("/ori/chat", {
                body: JSON.stringify({
                    context: [],
                    forwardedProps: {
                        accounts: ["Visa"],
                        aiConsent: 2,
                        categoryTree: [],
                        currency: "USD",
                        language: "en",
                        outcomes: [],
                        profileId: null,
                        regionCode: "US",
                        today: "2026-12-28",
                    },
                    messages: [{ content, id: `message-${runId}`, role: "user" }],
                    runId,
                    state: {},
                    threadId: `thread-${runId}`,
                    tools: [],
                }),
                headers: { "Content-Type": "application/json", "X-Run-Id": runId },
                method: "POST",
            });
            return response.json();
        };
        const source = { mimeType: "image/jpeg", type: "data", value: "/9j/4AAQSkY=" };

        await expect(send("photo", [{ source, type: "image" }])).resolves.toStrictEqual({ status: "notConfigured" });
    });

    it("another person holding the thread id can't read, change or delete the chat", async () => {
        const t = convexTest(schema, modules);
        const owner = await person(t);
        const stranger = await person(t);
        const { messages } = await owner.ask("run-1", ASKED);
        await messages.saveThread(THREAD, [ASKED, PROPOSED]);

        await expect(stranger.app.query(api.oriChats.get, { threadId: THREAD })).resolves.toBeNull();
        await expect(stranger.app.query(api.oriChats.latest, { profileId: null })).resolves.toBeNull();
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
        await expect(owner.request().runs.get("run-1")).resolves.toMatchObject({ runId: "run-1" });
    });

    it("a saved change is never waiting again, whatever order its reports arrive in", async () => {
        const t = convexTest(schema, modules);
        const { app, ask, request } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        const report = (changeId: string, outcome: "dropped" | "saved" | "undone", rowIds?: string[]) =>
            app.mutation(api.oriChats.reportOutcomes, { outcomes: [{ changeId, outcome, rowIds }], threadId: THREAD });

        await expect(report("change-1", "saved", ["row-1"])).resolves.toBe("recorded");
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({
            saved: 1,
            waiting: 1,
        });
        await report("change-1", "dropped");
        await report("change-1", "saved", ["row-1"]);

        // The next answer repeats both changes under the same ids.
        await ask("run-2", ASKED, PROPOSED, said("u2", "the coffee was six"), answered("a2", "change-1 change-2"));
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({
            saved: 1,
            waiting: 1,
        });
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
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({
            saved: 1,
            waiting: 0,
        });

        // Two phones with no signal paid another loan each, and the ledger has both.
        await report("change-2", "saved", ["row-2"]);
        await report("change-2", "saved", ["row-3"]);
        const { outcomes } = (await app.query(api.oriChats.get, { threadId: THREAD })) ?? expect.fail("deleted");
        expect(outcomes.find(({ changeId }) => changeId === "change-2")?.rowIds).toStrictEqual(["row-2", "row-3"]);
    });

    it.each(["remove", "forgetUser"] as const)(
        "%s leaves nothing, and a reply under way can't undo it",
        async (how) => {
            const t = convexTest(schema, modules);
            const owner = await person(t);
            const other = await person(t);
            await other.ask("run-1", ASKED, PROPOSED);
            const kept = await stored(t);

            const writing = await owner.ask("run-1", ASKED);
            await writing.activities.saveActivities(THREAD, [
                { activityType: "lookup", content: { of: "Netflix" }, id: "act-1", index: 1 },
            ]);
            // Accepted just before the delete, in a chat that has nothing in it yet.
            const starting = await owner.open("run-2", "u1", "thread-2");

            if (how === "remove") {
                await owner.app.mutation(api.oriChats.remove, { threadId: THREAD });
                await owner.app.mutation(api.oriChats.remove, { threadId: "thread-2" });
            } else {
                await t.mutation(internal.oriChats.forgetUser, { userId: owner.userId });
            }
            for (const [runId, threadId, stores] of [
                ["run-1", THREAD, writing],
                ["run-2", "thread-2", starting],
            ] as const) {
                await stores.messages.loadThread(threadId);
                await stores.messages.saveThread(threadId, [ASKED]);
                await expect(stores.finish([ASKED, PROPOSED])).rejects.toThrow("before its answer was stored");
                await stores.runs.update(runId, { finishedAt: Date.now(), status: "failed" });
                await stores.activities.saveActivities(threadId, []);
                // Another phone that has not heard of the delete.
                await expect(owner.accept(`${runId}-later`, "u2", threadId)).resolves.toStrictEqual({ status: "gone" });
            }
            await t.finishAllScheduledFunctions(vi.runAllTimers);

            await expect(stored(t)).resolves.toStrictEqual(kept);
        }
    );

    it("of two phones that send at once one gets the turn, and the other keeps its message for the next", async () => {
        const t = convexTest(schema, modules);
        const { accept, ask, open, request } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        const sent = await Promise.all([accept("run-2", "u2"), accept("run-3", "u3")]);
        expect(sent.map(({ status }) => status)).toStrictEqual(["accepted", "busy"]);
        await expect(accept("run-2", "u2")).resolves.toStrictEqual({ status: "busy" });
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        const first = [ASKED, PROPOSED, said("u3", "the rent"), answered("a3", "change-4")];
        const next = await open("run-3", "u3");
        await next.messages.loadThread(THREAD);
        await next.finish(first);
        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual(first);
    });

    it("a finished message is never answered again, and one that failed is", async () => {
        const t = convexTest(schema, modules);
        const { accept, ask, request } = await person(t);
        const failed = await ask("run-1", ASKED);
        await failed.runs.update("run-1", { status: "failed" });
        // The same request once more: only the person decides to try again, and that is a new one.
        await expect(accept("run-1", "u1")).resolves.toStrictEqual({ status: "settled" });
        await ask("run-2", ASKED, PROPOSED);
        for (const runId of ["run-1", "run-2", "run-3"]) {
            await expect(accept(runId, "u1")).resolves.toStrictEqual({ status: "settled" });
        }
        await expect(accept("run-2", "u9")).resolves.toStrictEqual({ status: "invalid" });
        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual([ASKED, PROPOSED]);
    });

    it("a capture is only paid for with an answer that was stored, once per message", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const { admit, open } = await person(t);
        const owed = () =>
            t.run(async ({ db }) => ({
                held: (await db.query("captureReservations").collect()).length,
                used: (await db.query("captureMonths").first())?.used,
            }));
        const answer = async (runId: string, messages: ModelMessage[]) => {
            const stores = await open(runId, lastAsked(messages));
            await expect(admit(stores.run)).resolves.toBe("ok");
            await stores.messages.loadThread(THREAD);
            await stores.messages.saveThread(THREAD, messages.slice(0, -1));
            return stores;
        };

        const died = await answer("run-1", [ASKED, PROPOSED]);
        await expect(owed()).resolves.toStrictEqual({ held: 1, used: 0 });
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        await expect(owed()).resolves.toStrictEqual({ held: 0, used: 0 });
        // It was only slow. Its answer came after the person was told there was none.
        await expect(died.finish([ASKED, PROPOSED])).rejects.toThrow("before its answer was stored");

        const again = await answer("run-2", [ASKED, PROPOSED]);
        await again.finish([ASKED, PROPOSED]);
        await expect(owed()).resolves.toStrictEqual({ held: 0, used: 1 });
        await again.runs.update("run-2", { status: "failed" });
        await expect(again.runs.get("run-2")).resolves.toMatchObject({ status: "completed" });

        const next = [ASKED, PROPOSED, said("u2", "and a taxi"), answered("a2", "change-3")];
        await (await answer("run-3", next)).finish(next);
        await expect(owed()).resolves.toStrictEqual({ held: 0, used: 2 });
    });

    it("an answer that could not be stored fails, live and when it is followed, and costs nothing", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const { accept, admit, ctx, userId } = await person(t);
        const accepted = await accept("run-1", "u1");
        if (accepted.status !== "accepted") {
            throw new Error(accepted.status);
        }
        const { run } = accepted;
        await expect(admit(run)).resolves.toBe("ok");
        const chats = oriPersistence(ctx, userId, broughtBy, accepted);
        const written: string[] = [];
        const log = {
            append: async (chunks: readonly { type: string }[]) => chunks.map(({ type }) => String(written.push(type))),
            close: () => Promise.resolve(),
            read: async function* read() {
                // Nothing is replayed here.
            },
            resumeFrom: () => null,
            snapshot: () => Promise.resolve([]),
        };
        const stream = chat({
            adapter: new AnswerAdapter(async function* answer() {
                chats.answered({ dropped: [], useful: true });
                // Over what one row may hold, so the last write fails.
                yield { answer: { text: "a word ".repeat(100_000) }, type: "answer" as const };
            }),
            messages: [{ content: "coffee 4", id: "u1", role: "user" }],
            middleware: [withPersistence(chats)],
            outputSchema: { properties: { text: { type: "string" } }, required: ["text"], type: "object" },
            runId: "run-1",
            stream: true,
            threadId: THREAD,
        });
        const response = toServerSentEventsResponse(onlyStored(stream, chats.stored), {
            durability: { adapter: replyLog(log, () => t.mutation(internal.oriChats.end, { run })) },
        });
        const live = await response.text();
        for (const heard of [live, written.join(" ")]) {
            expect(heard).toContain("RUN_ERROR");
            expect(heard).not.toContain("RUN_FINISHED");
        }
        const owed = await t.run(async ({ db }) => ({
            held: (await db.query("captureReservations").collect()).length,
            used: (await db.query("captureMonths").first())?.used,
        }));
        expect(owed).toStrictEqual({ held: 0, used: 0 });
        await expect(accept("run-2", "u1")).resolves.toMatchObject({ status: "accepted" });
    });

    it("a refused message leaves no chat and no reservation behind", async () => {
        const t = convexTest(schema, modules);
        const { open } = await person(t);
        const { run } = await open("run-1", "u1");
        await t.mutation(internal.oriChats.withdraw, { run });
        await expect(stored(t)).resolves.toStrictEqual([]);
    });

    it("a message refused in a chat that goes on leaves it as it was", async () => {
        const t = convexTest(schema, modules);
        const { ask, open } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        const seen = async () =>
            (await stored(t)).map((row) => ("message" in row ? { ...row, message: row.message.length } : row));
        const before = await seen();
        vi.advanceTimersByTime(1000);
        const { run } = await open("run-2", "u2");
        await t.mutation(internal.oriChats.withdraw, { run });
        await expect(seen()).resolves.toStrictEqual(before);
    });

    it("a refusal that comes late takes nothing from the message sent again since", async () => {
        const t = convexTest(schema, modules);
        const { accept, app, ask, open, request } = await person(t);
        const { run: late } = await open("run-1", "u1", THREAD, ASKED);
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        await expect(accept("run-2", "u1", THREAD, { question: ASKED })).resolves.toMatchObject({ status: "accepted" });
        await t.mutation(internal.oriChats.withdraw, { run: late });
        await expect(request().messages.loadThread(THREAD)).resolves.toMatchObject([ASKED]);
        await expect(app.query(api.oriChats.get, { threadId: THREAD })).resolves.toMatchObject({ asked: "u1" });
        await expect(request().runs.get("run-2")).resolves.toMatchObject({ status: "running" });
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        await ask("run-3", ASKED, PROPOSED);
        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual([ASKED, PROPOSED]);
    });

    it("a message refused late and sent again after another is not put in the chat twice", async () => {
        const t = convexTest(schema, modules);
        const { accept, ask, open, request } = await person(t);
        const { run: late } = await open("run-1", "u1", THREAD, ASKED);
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        const thread = [ASKED, said("u2", "Taxi 5"), answered("a2", "change-3")];
        await ask("run-2", ...thread);
        await t.mutation(internal.oriChats.withdraw, { run: late });
        await expect(request().runs.get("run-1")).resolves.toMatchObject({ status: "failed" });
        await expect(accept("run-3", "u1", THREAD, { question: ASKED })).resolves.toStrictEqual({ status: "settled" });
        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual(thread);
    });

    it("a message is in the chat once it is accepted, also when its reply dies before a word", async () => {
        const t = convexTest(schema, modules);
        const { accept, app, ask, request } = await person(t);
        const photo: ModelMessage = {
            ...said("u1", [{ source: { mimeType: "image/jpeg", type: "data", value: "/9j/4AAQ" }, type: "image" }]),
            metadata: { ori: { media: ["image"] } },
        };
        await accept("run-1", "u1", THREAD, { question: photo });
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        const [left] = await request().messages.loadThread(THREAD);
        expect(left).toMatchObject({ content: "[image]", id: "u1", metadata: { ori: { media: ["image"] } } });
        await expect(request().runs.get("run-1")).resolves.toMatchObject({ status: "failed" });
        await expect(app.query(api.oriChats.get, { threadId: THREAD })).resolves.toMatchObject({ asked: "u1" });

        await accept("run-2", "u2", THREAD, { question: said("u2", "coffee 4") });
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({ title: "coffee 4" });
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        // Sent again it is still one message.
        await ask("run-3", photo, said("u2", "coffee 4"), answered("a2", "change-1"));
        const thread = await request().messages.loadThread(THREAD);
        expect(thread.map(({ id }) => id)).toStrictEqual(["u1", "u2", "a2"]);
    });

    it("sending an old message again never takes away what was said after it", async () => {
        const t = convexTest(schema, modules);
        const { accept, ask, request } = await person(t);
        await (await ask("run-1", ASKED)).runs.update("run-1", { status: "failed" });
        const thread = [ASKED, said("u2", "Taxi 5"), answered("a2", "change-3")];
        await ask("run-2", ...thread);
        // From a phone that has not heard of the second one.
        await expect(accept("run-3", "u1")).resolves.toStrictEqual({ status: "settled" });
        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual(thread);
    });

    it("a message takes the place of a row a shorter chat has not cleaned up yet", async () => {
        const t = convexTest(schema, modules);
        const { ask, request } = await person(t);
        const { finish } = await ask("run-1", ASKED);
        await t.run(async ({ db }) => {
            const { _id: chatId } = (await db.query("oriChats").first()) ?? expect.fail("no chat");
            await db.insert("oriChatRows", { body: "{}", chatId, kind: "message", position: 2 });
        });
        await finish([ASKED, PROPOSED]);
        const thread = [ASKED, PROPOSED, said("u2", "Taxi 5"), answered("a2", "change-3")];
        await ask("run-2", ...thread);
        await expect(request().messages.loadThread(THREAD)).resolves.toStrictEqual(thread);
    });

    it("a chat deleted before its message is admitted reserves nothing", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const { admit, app, open } = await person(t);
        const { run } = await open("run-1", "u1");
        await app.mutation(api.oriChats.remove, { threadId: THREAD });
        await expect(admit(run)).resolves.toBe("gone");
        await expect(t.run(({ db }) => db.query("captureReservations").collect())).resolves.toStrictEqual([]);
    });

    it("a saved chat names the message its running reply is for", async () => {
        const t = convexTest(schema, modules);
        const { ask, open, request } = await person(t);
        await (await ask("run-1", said("u1", "Taxi 5"))).runs.update("run-1", { status: "failed" });
        await open("run-2", "u2");
        const marks = async () =>
            (await request().messages.loadThread(THREAD)).map(({ metadata }) => metadata?.["ori"]?.answering);
        await expect(marks()).resolves.toStrictEqual([undefined, "run-2"]);
        await vi.advanceTimersByTimeAsync(31_000);
        await t.finishInProgressScheduledFunctions();
        await expect(marks()).resolves.toStrictEqual([undefined, undefined]);
    });

    it("a chat belongs to the profile it was started in", async () => {
        const t = convexTest(schema, modules);
        const { accept, app, ask } = await person(t);
        await ask("run-1", ASKED, PROPOSED);
        const work = await accept("run-2", "u1", "thread-2", { profileId: "work" });
        expect(work.status).toBe("accepted");
        await expect(accept("run-3", "u2", THREAD, { profileId: "work" })).resolves.toStrictEqual({
            status: "invalid",
        });
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({ threadId: THREAD });
        await expect(app.query(api.oriChats.latest, { profileId: "work" })).resolves.toMatchObject({
            threadId: "thread-2",
        });
        const paginationOpts = { cursor: null, numItems: 9 };
        await expect(app.query(api.oriChats.list, { paginationOpts })).resolves.toMatchObject({
            page: [{ profileId: "work" }, { profileId: null }],
        });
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

    it("erasing all of them late takes what began before, however many, and leaves what began since", async () => {
        const t = convexTest({ modules, schema, transactionLimits: true });
        const owner = await person(t);
        const other = await person(t);
        const open = async ({ open: accepted }: typeof owner, threadId: string) => {
            const stores = await accepted(threadId, "u1", threadId);
            await stores.messages.loadThread(threadId);
            await stores.messages.saveThread(threadId, [ASKED]);
            return stores;
        };
        for (let index = 0; index < 25; index += 1) {
            await open(owner, `old-${index}`);
        }
        const writing = await open(owner, "written");
        await open(other, "old-1");
        vi.advanceTimersByTime(1000);
        const before = await owner.app.mutation(api.oriChats.serverTime, {});
        vi.advanceTimersByTime(1000);
        await open(owner, "new");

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
        const next = said("u2", "the coffee was six");
        const { finish, messages } = await ask("run-2", ASKED, PROPOSED, next);
        await messages.saveThread(THREAD, [ASKED, next]);
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({
            saved: 1,
            waiting: 0,
        });

        await vi.advanceTimersByTimeAsync(1);
        await t.finishInProgressScheduledFunctions();
        await finish([ASKED, next, PROPOSED]);
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({
            saved: 1,
            waiting: 1,
        });
        const reopened = await request().messages.loadThread(THREAD);
        expect(reopened.at(-1)?.metadata).toStrictEqual({ ori: { outcomes: { "change-1": "saved" } } });
    });

    it("a reply the person stopped is told apart from one that broke, also after a reload", async () => {
        const t = convexTest(schema, modules);
        const { ask, request, userId } = await person(t);
        const stop = (runId: string) => t.mutation(internal.oriStreamLog.cancel, { runId, userId });
        const [broke, late, early] = [said("u1", "Taxi 5"), said("u2", "Coffee 4"), said("u3", "Bread 2")];
        const [one, two] = [answered("a1", "change-1"), answered("a2", "change-2")];
        await (await ask("run-1", broke)).runs.update("run-1", { status: "aborted" });
        // The answer was ready when the stop arrived, and must not come back.
        const { finish, runs } = await ask("run-2", broke, late);
        await stop("run-2");
        await expect(finish([broke, late, one])).rejects.toThrow("before its answer was stored");
        await runs.update("run-2", { status: "failed" });
        await stop("run-3");
        await (await ask("run-3", broke, late, early)).runs.update("run-3", { status: "aborted" });
        const stops = async () =>
            (await request().messages.loadThread(THREAD)).map(({ metadata }) => metadata?.["ori"]?.stopped);
        await expect(stops()).resolves.toStrictEqual([undefined, true, true]);

        await ask("run-4", broke, late, early, two);
        await stop("run-4");
        await expect(stops()).resolves.toStrictEqual([undefined, true, undefined, undefined]);
    });

    it("a photo of installments counts once its form is saved, and names the chat", async () => {
        const t = convexTest(schema, modules);
        const { app, ask } = await person(t);
        await ask("run-1", said("u1", "[image]"), answered("a1", "installments"));
        const latest = () => app.query(api.oriChats.latest, { profileId: null });
        await expect(latest()).resolves.toMatchObject({ about: "installments", saved: 0, title: null, waiting: 1 });

        await app.mutation(api.oriChats.reportOutcomes, {
            outcomes: [{ changeId: "u1", outcome: "saved", rowIds: ["row-1"] }],
            threadId: THREAD,
        });
        await expect(latest()).resolves.toMatchObject({ saved: 1, waiting: 0 });
    });

    it("a chat of only photos is called what the first one was of", async () => {
        const t = convexTest(schema, modules);
        const { app, ask } = await person(t);
        await ask("run-1", said("u1", "[image]"), answered("a1", "shop: Supermax"));
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({ title: "Supermax" });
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
        // The bytes as numbers. A time can end in the same digits.
        expect(everything).not.toMatch(/\b65,/u);
        expect(everything).not.toContain("R0lGODlh");
        expect(everything).not.toContain("row-1");
        const [first, second] = await request().messages.loadThread(THREAD);
        expect(first).toMatchObject({ content: "[image]", metadata: { ori: { media: ["image"] } } });
        expect(second).toMatchObject({
            content: [{ content: "and this", type: "text" }],
            metadata: { ori: { media: ["audio"] } },
        });
        await expect(app.query(api.oriChats.latest, { profileId: null })).resolves.toMatchObject({ title: "and this" });
    });
});
