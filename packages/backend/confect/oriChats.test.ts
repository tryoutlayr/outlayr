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
const ORI_TABLES = ["oriChats", "oriChatRows", "oriChatChanges", "oriChatRuns"] as const;

const changeIdsIn = ({ content }: ModelMessage) =>
    typeof content === "string" ? (content.match(/change-\d+/gu) ?? []) : [];

const said = (id: string, content: ModelMessage["content"]): ModelMessage => ({ content, id, role: "user" });
const answered = (id: string, content: string): ModelMessage => ({ content, id, role: "assistant" });

const ASKED = said("u1", "twenty at Netflix and five for coffee");
const PROPOSED = answered("a1", "change-1 change-2");

async function person(t: TestConvex<typeof schema>) {
    const identity = await seedAuthUser(t);
    // SAFETY: convex-test calls the same functions with the same arguments; it only types inline handlers on top.
    const ctx = { runMutation: t.mutation, runQuery: t.query } as Pick<ActionCtx, "runMutation" | "runQuery">;
    const request = () => oriPersistence(ctx, identity.userId, changeIdsIn).stores;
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

        // Saved while the answer was still being written, so its message isn't stored yet.
        await expect(report("change-1", "saved", ["row-1"])).resolves.toBe("recorded");
        await messages.saveThread(THREAD, [ASKED, PROPOSED]);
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
            await owner.app.mutation(api.oriChats.reportOutcomes, {
                outcomes: [{ changeId: "change-1", outcome: "saved" }],
                threadId: THREAD,
            });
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
                await stores.messages.saveThread(THREAD, [ASKED, PROPOSED]);
                await stores.runs.update(runId, { finishedAt: Date.now(), status: "completed" });
                await stores.activities.saveActivities(THREAD, []);
            }
            await t.finishAllScheduledFunctions(vi.runAllTimers);

            await expect(stored(t)).resolves.toStrictEqual(kept);
        }
    );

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
                metadata: { preview: bytes, raw: new Uint8Array(2000).fill(65) },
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
        const [first, second] = await request().messages.loadThread(THREAD);
        expect(first).toMatchObject({ content: "[image]", metadata: { ori: { media: ["image"] } } });
        expect(second).toMatchObject({
            content: [{ content: "and this", type: "text" }],
            metadata: { ori: { media: ["audio"] } },
        });
        await expect(app.query(api.oriChats.latest, {})).resolves.toMatchObject({ title: "and this" });
    });
});
