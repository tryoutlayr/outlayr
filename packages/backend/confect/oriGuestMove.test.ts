/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { EventType } from "@tanstack/ai";
import type { ModelMessage, StreamChunk } from "@tanstack/ai";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import schema from "../convex/schema";
import { runEdge } from "./lib/runEdge";
import { oriPersistence, questionOf } from "./oriChats.persistence";
import { closeDeadRun } from "./oriStores";
import { oriStreamLog } from "./oriStreamLog.adapter";
import { asIdentity, modules, seedAuthUser } from "./test.helpers";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const broughtBy = ({ content }: ModelMessage) => ({
    changeIds: typeof content === "string" ? (content.match(/change-\d+/gu) ?? []) : [],
    installments: false,
    name: null,
});

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Both upstream copies are gone already, so retiring a guest settles on its first pass.
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: URL) =>
            String(input).includes("revenuecat")
                ? Response.json({}, { status: 404 })
                : Response.json({ deletion_errors: [] }, { status: 200 })
        )
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function setup() {
    const t = convexTest({ modules, schema, transactionLimits: true });
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    // SAFETY: outside a function `t` runs these exactly as an action's ctx does; only their generics differ.
    const ctx = { runMutation: t.mutation, runQuery: t.query } as Pick<ActionCtx, "runMutation" | "runQuery">;
    const person = async (guest: boolean) => {
        const identity = await seedAuthUser(t, { guest });
        const { userId } = identity;
        const accept = async (threadId: string, runId: string, messageId: string, text = "") => {
            const question = questionOf({ content: text, id: messageId, role: "user" }, broughtBy);
            const sent = { ...question, messageId, profileId: null, runId, threadId, userId };
            const accepted = await t.mutation(internal.oriChats.accept, sent);
            if (accepted.status !== "accepted") {
                throw new Error(accepted.status);
            }
            return accepted;
        };
        return {
            app: asIdentity(t, identity),
            /** One request of the route, up to the question being saved. */
            async ask(threadId: string, text: string) {
                const runId = `${userId}-${threadId}-${text}`;
                const id = `${threadId}-${text}`;
                const accepted = await accept(threadId, runId, id, text);
                const { answered, stores } = oriPersistence(ctx, userId, broughtBy, accepted);
                const thread = await stores.messages.loadThread(threadId);
                await stores.messages.saveThread(threadId, thread);
                const finish = async (content: string) => {
                    answered({ dropped: [], useful: true });
                    await stores.messages.saveThread(threadId, [...thread, { content, id: "a", role: "assistant" }]);
                };
                return { chatId: accepted.chatId, finish, runId, stores };
            },
            async read(threadId: string) {
                const { messages } = oriPersistence(ctx, userId, broughtBy).stores;
                return (await messages.loadThread(threadId)).map(({ content }) => content);
            },
            userId,
        };
    };
    const owned = (userId: string) =>
        t.run(async ({ db }) => {
            const mine = await Promise.all(
                (["oriChats", "oriChatRuns", "oriStreamRuns", "oriStreamErasures"] as const).map((table) =>
                    db.query(table).collect()
                )
            );
            return mine.flat().filter((row) => row.userId === userId).length;
        });
    const links = () => t.run(({ db }) => db.query("guestLinks").collect());
    const link = (guestId: string, accountId: string) => t.mutation(internal.guests.link, { accountId, guestId });
    const settle = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(HOUR));
    /** What sign-in queued to run at once, and none of what waits for hours. */
    const move = async () => {
        for (let pass = 0; pass < 7; pass += 1) {
            await t.finishInProgressScheduledFunctions();
            vi.advanceTimersByTime(1);
        }
    };
    /** As when the server was down or a job failed. */
    const loseJobs = () =>
        t.run(async ({ db, scheduler }) => {
            const jobs = await db.system.query("_scheduled_functions").collect();
            await Promise.all(jobs.map(({ _id }) => scheduler.cancel(_id)));
        });
    const pendingJobs = () =>
        t.run(async ({ db }) =>
            (await db.system.query("_scheduled_functions").collect())
                .filter(({ state }) => state.kind === "pending")
                .map(({ name }) => name)
        );
    return { ctx, link, links, loseJobs, move, owned, pendingJobs, person, settle, t };
}

describe("a guest's chats when the guest signs in", () => {
    it("a move cut short erases nothing, and is finished later with nothing left under the guest", async () => {
        const { link, links, loseJobs, owned, pendingJobs, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        for (let index = 0; index < 105; index += 1) {
            await guest.ask(`chat-${index}`, "hola");
        }
        await link(guest.userId, account.userId);
        await loseJobs();
        await t.mutation(internal.guests.forget, { guestId: guest.userId });
        await expect(pendingJobs()).resolves.toStrictEqual(["guests:forget"]);
        await loseJobs();

        await expect(owned(guest.userId)).resolves.toBe(10);
        await expect(owned(account.userId)).resolves.toBe(200);

        await t.mutation(internal.guests.resumeLinks, {});
        await settle();
        await expect(owned(guest.userId)).resolves.toBe(0);
        await expect(owned(account.userId)).resolves.toBe(210);
        await expect(account.read("chat-104")).resolves.toStrictEqual(["hola"]);

        vi.advanceTimersByTime(2 * HOUR);
        await t.mutation(internal.guests.resumeLinks, {});
        await settle();
        await expect(links()).resolves.toStrictEqual([]);
        await expect(owned(account.userId)).resolves.toBe(210);
    });

    it("a move that fails erases nothing, and the retirement tries it again", async () => {
        const { link, loseJobs, owned, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        await guest.ask("chat", "hola");
        // Two chats by one id make every lookup of it fail.
        await account.ask("chat", "mine");
        const twin = await t.run(async ({ db }) => {
            const empty = { length: 0, revision: 0 };
            return await db.insert("oriChats", {
                activity: empty,
                lastActiveAt: 1,
                message: empty,
                profileId: null,
                saved: 0,
                threadId: "chat",
                userId: account.userId,
                waiting: 0,
            });
        });
        await link(guest.userId, account.userId);
        await loseJobs();

        await t.action(internal.guests.retire, { guestId: guest.userId });
        await expect(guest.read("chat")).resolves.toStrictEqual(["hola"]);

        await t.run(({ db }) => db.delete(twin));
        await settle();
        await expect(owned(guest.userId)).resolves.toBe(0);
        const { page } = await account.app.query(api.oriChats.list, { paginationOpts: { cursor: null, numItems: 9 } });
        expect(page.map(({ title }) => title).toSorted()).toStrictEqual(["hola", "mine"]);
    });

    it("the account's own chat by the same id stays apart from the guest's", async () => {
        const { link, person, settle } = setup();
        const guest = await person(true);
        const account = await person(false);
        await guest.ask("chat", "from the guest");
        await account.ask("chat", "mine");
        await account.ask("older", "mine too");

        await link(guest.userId, account.userId);
        await settle();

        await expect(account.read("chat")).resolves.toStrictEqual(["mine"]);
        const { page } = await account.app.query(api.oriChats.list, { paginationOpts: { cursor: null, numItems: 9 } });
        expect(page).toHaveLength(3);
        const moved = page.find(({ title }) => title === "from the guest");
        await expect(account.read(moved?.threadId ?? "")).resolves.toStrictEqual(["from the guest"]);
    });

    it("a chat the guest deleted does not close the account's own chat by the same id", async () => {
        const { ctx, link, move, person, settle } = setup();
        const guest = await person(true);
        const account = await person(false);
        await guest.ask("chat", "hola");
        await guest.app.mutation(api.oriChats.remove, { threadId: "chat" });
        const { chatId, runId } = await account.ask("chat", "mine");
        await link(guest.userId, account.userId);
        await move();

        const log = oriStreamLog(ctx, {
            request: new Request("https://x.test/ori", { headers: { "X-Run-Id": runId }, method: "POST" }),
            userId: account.userId,
            writer: { abortController: new AbortController(), chatId },
        });
        const chunk: StreamChunk = { delta: "one", messageId: "m", type: EventType.TEXT_MESSAGE_CONTENT };
        await expect(log.append([chunk])).resolves.toHaveLength(1);
        await log.close();
        await settle();
    });

    it("nobody but the account the guest signed in to gets or erases the guest's chats", async () => {
        const { link, links, owned, person, settle } = setup();
        const guest = await person(true);
        const account = await person(false);
        const stranger = await person(false);
        await guest.ask("chat", "hola");

        await link(guest.userId, account.userId);
        await link(guest.userId, stranger.userId);
        await stranger.app.mutation(api.oriChats.removeGuestChats, { guestId: guest.userId });
        await expect(links()).resolves.toMatchObject([{ accountId: account.userId, unwanted: false }]);
        await settle();
        await stranger.app.mutation(api.oriChats.removeGuestChats, { guestId: guest.userId });
        await settle();

        await expect(owned(stranger.userId)).resolves.toBe(0);
        await expect(account.read("chat")).resolves.toStrictEqual(["hola"]);
    });

    it("a reply under way is followed from the account, and saved there", async () => {
        const { ctx, link, move, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        const { chatId, finish, runId } = await guest.ask("chat", "hola");
        const log = oriStreamLog(ctx, {
            request: new Request("https://x.test/ori", { headers: { "X-Run-Id": runId }, method: "POST" }),
            userId: guest.userId,
            writer: { abortController: new AbortController(), chatId },
        });
        const text = (delta: string): StreamChunk => ({
            delta,
            messageId: "m",
            type: EventType.TEXT_MESSAGE_CONTENT,
        });
        await log.append([text("one ")]);

        await link(guest.userId, account.userId);
        await move();

        await log.append([text("two")]);
        await expect(
            t.query(internal.oriStreamLog.read, { after: 0, runId, userId: account.userId })
        ).resolves.toMatchObject({ ended: false, tail: 2 });
        await log.close();
        await finish("one two");
        await expect(account.read("chat")).resolves.toStrictEqual(["hola", "one two"]);
        await expect(
            t.query(internal.oriChats.activeRun, { threadId: "chat", userId: account.userId })
        ).resolves.toBeNull();
        await settle();
    });

    it("a reply whose log has not moved yet still holds its chat, until it ends", async () => {
        const { ctx, link, loseJobs, person, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        const { chatId, runId } = await guest.ask("chat", "hola");
        const log = oriStreamLog(ctx, {
            request: new Request("https://x.test/ori", { headers: { "X-Run-Id": runId }, method: "POST" }),
            userId: guest.userId,
            writer: { abortController: new AbortController(), chatId },
        });
        const chunk: StreamChunk = { delta: "one", messageId: "m", type: EventType.TEXT_MESSAGE_CONTENT };
        await log.append([chunk]);
        await link(guest.userId, account.userId);
        await loseJobs();
        // One pass: the chats. The log is for the next one.
        await t.mutation(internal.guests.forget, { guestId: guest.userId });
        await loseJobs();
        const active = async () => {
            const thread = { threadId: "chat", userId: account.userId };
            // SAFETY: `closeDeadRun` only runs queries and mutations.
            await runEdge(closeDeadRun(ctx as ActionCtx, thread));
            return await t.query(internal.oriChats.activeRun, thread);
        };

        await vi.advanceTimersByTimeAsync(30_000);
        await log.append([chunk]);
        await expect(active()).resolves.not.toBeNull();

        await log.close();
        await expect(active()).resolves.toBeNull();
    });

    it("deleting a guest's chat that got another id in the account closes the log of its reply too", async () => {
        const { ctx, link, move, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        await account.ask("chat", "mine");
        const { chatId, runId } = await guest.ask("chat", "from the guest");
        const log = oriStreamLog(ctx, {
            request: new Request("https://x.test/ori", { headers: { "X-Run-Id": runId }, method: "POST" }),
            userId: guest.userId,
            writer: { abortController: new AbortController(), chatId },
        });
        await log.append([{ delta: "secret", messageId: "m", type: EventType.TEXT_MESSAGE_CONTENT }]);
        await link(guest.userId, account.userId);
        await move();
        const read = () => t.query(internal.oriStreamLog.read, { after: 0, runId, userId: account.userId });
        await expect(read()).resolves.toMatchObject({ tail: 1 });

        await account.app.mutation(api.oriChats.remove, { threadId: chatId });
        await expect(read()).resolves.toBeNull();
        await log.close();
        await settle();
    });

    it("a change the reply under way replaces is settled in the account's chat, never in its own by that id", async () => {
        const { link, move, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        for (const [owner, threadId] of [
            [guest, "moved"],
            [guest, "both"],
            [account, "both"],
        ] as const) {
            await (await owner.ask(threadId, "hola")).finish("change-1");
        }
        await link(guest.userId, account.userId);
        await move();
        const drop = (threadId: string) =>
            t.mutation(internal.oriChats.recordOutcomes, {
                outcomes: [{ changeId: "change-1", outcome: "dropped" }],
                threadId,
                userId: guest.userId,
            });

        await expect(drop("moved")).resolves.toBe("recorded");
        await expect(account.app.query(api.oriChats.get, { threadId: "moved" })).resolves.toMatchObject({ waiting: 0 });
        await expect(drop("both")).resolves.toBe("gone");
        await expect(account.app.query(api.oriChats.get, { threadId: "both" })).resolves.toMatchObject({ waiting: 1 });
        await settle();
    });

    it("keeping only the account's ledger erases what that guest brought, and nothing else", async () => {
        const { link, loseJobs, person, settle } = setup();
        const first = await person(true);
        const second = await person(true);
        const account = await person(false);
        await account.ask("mine", "mine");
        await first.ask("left", "hola");
        await first.ask("continued", "hola");
        await second.ask("second", "hola");
        await link(first.userId, account.userId);
        await settle();
        await link(second.userId, account.userId);
        // The answer can arrive before the chats do.
        await loseJobs();
        await account.ask("continued", "and today?");

        await account.app.mutation(api.oriChats.removeGuestChats, { guestId: first.userId });
        await settle();
        const titles = async () => {
            const { page } = await account.app.query(api.oriChats.list, {
                paginationOpts: { cursor: null, numItems: 9 },
            });
            return page.map(({ threadId }) => threadId).toSorted();
        };
        await expect(titles()).resolves.toStrictEqual(["continued", "mine"]);
        await expect(second.read("second")).resolves.toStrictEqual(["hola"]);

        await account.app.mutation(api.oriChats.removeGuestChats, { guestId: second.userId });
        await settle();
        await expect(titles()).resolves.toStrictEqual(["continued", "mine"]);
    });

    it.each(["before", "after"] as const)(
        "what the guest erased goes when the call is made by the account, %s its chats moved",
        async (when) => {
            const { link, loseJobs, move, person, settle } = setup();
            const guest = await person(true);
            const stranger = await person(false);
            const account = await person(false);
            await account.ask("mine", "mine");
            await guest.ask("erased", "hola");
            vi.advanceTimersByTime(1000);
            const before = await guest.app.mutation(api.oriChats.serverTime, {});
            vi.advanceTimersByTime(1000);
            await guest.ask("since", "hola");
            await link(guest.userId, account.userId);
            if (when === "after") {
                await move();
            }

            const erase = { before, guestId: guest.userId, userId: account.userId };
            await stranger.app.mutation(api.oriChats.removeAll, { ...erase, userId: stranger.userId });
            // It was sent as the account, and someone else was signed in on that phone by the time it left.
            await expect(stranger.app.mutation(api.oriChats.removeAll, erase)).rejects.toThrow("another account");
            await expect(account.app.mutation(api.oriChats.removeAll, erase)).resolves.toBeTruthy();
            await settle();
            await loseJobs();

            const { page } = await account.app.query(api.oriChats.list, {
                paginationOpts: { cursor: null, numItems: 9 },
            });
            expect(page.map(({ threadId }) => threadId).toSorted()).toStrictEqual(["mine", "since"]);
        }
    );
});

describe("a chat nobody wrote in for 90 days", () => {
    const sweep = { cursor: null };

    it("is erased for a guest on day 90 and not before, and never for an account", async () => {
        const { owned, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        await account.ask("chat", "hola");
        await guest.ask("used", "hola");
        const { finish } = await guest.ask("old", "hola");
        vi.advanceTimersByTime(8 * MINUTE);
        await finish("answer");
        vi.advanceTimersByTime(60 * DAY);
        await guest.ask("used", "again");
        // 90 days since the question, not yet since its answer.
        vi.advanceTimersByTime(30 * DAY - 2 * MINUTE);
        await t.mutation(internal.oriChats.forgetIdleGuests, sweep);
        await expect(guest.read("old")).resolves.toStrictEqual(["hola", "answer"]);

        vi.advanceTimersByTime(3 * MINUTE);
        await t.mutation(internal.oriChats.forgetIdleGuests, sweep);
        await settle();

        await expect(guest.read("old")).resolves.toStrictEqual([]);
        await expect(guest.read("used")).resolves.toStrictEqual(["hola", "again"]);
        await expect(account.read("chat")).resolves.toStrictEqual(["hola"]);
        await expect(owned(account.userId)).resolves.toBe(2);
    });

    it("stays when its guest signs in that day, whether or not it has moved yet", async () => {
        const { link, loseJobs, person, settle, t } = setup();
        const guest = await person(true);
        const account = await person(false);
        await guest.ask("chat", "hola");
        vi.advanceTimersByTime(90 * DAY);

        await link(guest.userId, account.userId);
        await loseJobs();
        await t.mutation(internal.oriChats.forgetIdleGuests, sweep);
        await expect(guest.read("chat")).resolves.toStrictEqual(["hola"]);

        await t.mutation(internal.guests.resumeLinks, {});
        await settle();
        await t.mutation(internal.oriChats.forgetIdleGuests, sweep);
        await settle();
        await expect(account.read("chat")).resolves.toStrictEqual(["hola"]);
    });
});
