import { describe, expect, it } from "vite-plus/test";

import { createOriLine, queueIn } from "./ori-line";
import type { OriLine } from "./ori-line";
import { forgetAllUnsent, forgetUnsentIn, leftChat } from "./ori-unsent";
import type { OriSaid } from "./ori-unsent";

const NOW = Date.UTC(2026, 11, 28, 12);
const MINUTE = 60_000;

const lineOf = (threadId: string, isNew = true) =>
    createOriLine(threadId, {
        isNew: () => isNew,
        recorded: () => undefined,
        report: () => ({ outcomes: [], today: "2026-12-28" }),
        token: () => Promise.resolve(null),
        url: "http://localhost/ori/chat",
    });

const words = (id: string): OriSaid => ({ id, photo: null, take: null, text: id });

/** What reaches the library, in order. */
const going = (line: OriLine, idle: boolean) => line.letGo(idle).map(({ id }) => id);

const waiting = (line: OriLine) => queueIn(line.get(), []).map(({ id }) => id);

function talking(threadId: string) {
    const line = lineOf(threadId);
    line.say(words("coffee"), true);
    expect(going(line, true)).toStrictEqual(["coffee"]);
    line.say(words("taxi"), false);
    line.say(words("lunch"), false);
    expect(going(line, false)).toStrictEqual(["taxi", "lunch"]);
    return line;
}

describe("the words said in a chat", () => {
    it("wait for the person after a failure, and then each goes out once", () => {
        const line = talking("failed");
        line.fail(new Error("provider"), "coffee");
        expect(going(line, true)).toStrictEqual([]);
        expect(waiting(line)).toStrictEqual(["taxi", "lunch"]);

        line.remove("taxi");
        line.say(words("bread"), true);
        expect(going(line, true)).toStrictEqual(["lunch", "bread"]);
        expect(going(line, true)).toStrictEqual([]);
    });

    it("go on by themselves after a stop, without the one that was stopped", () => {
        const line = talking("stopped");
        line.stop("coffee");
        expect(going(line, false)).toStrictEqual([]);
        expect(going(line, true)).toStrictEqual(["taxi", "lunch"]);
    });

    it("come back with a chat the server had not stored yet, and go out only if it was left a moment ago", () => {
        const left = (threadId: string, back: number) => {
            talking(threadId).leave("ana", NOW);
            expect(leftChat("ana")?.threadId).toBe(threadId);
            expect(leftChat("leo")).toBeUndefined();
            const again = lineOf(threadId, false);
            again.open("ana", NOW + back);
            expect(waiting(again)).toStrictEqual(["coffee", "taxi", "lunch"]);
            return going(again, true);
        };
        expect(left("soon", MINUTE)).toStrictEqual(["coffee", "taxi", "lunch"]);
        expect(left("late", 3 * MINUTE)).toStrictEqual([]);
        expect(leftChat("ana")).toBeUndefined();
    });

    it("move to the next new chat when theirs was deleted", () => {
        const line = talking("deleted");
        line.vanish();
        line.leave("ana", NOW);
        const other = lineOf("another", false);
        other.open("ana", NOW);
        expect(waiting(other)).toStrictEqual([]);
        const next = lineOf("next");
        next.open("ana", NOW);
        expect(going(next, true)).toStrictEqual(["coffee", "taxi", "lunch"]);
    });

    it.each([
        ["the person deleted the chat", () => forgetUnsentIn({ threadId: "dropped", userId: "ana" })],
        ["they signed out", forgetAllUnsent],
    ])("are dropped once %s, also those its open screen still holds", (_, forget) => {
        const line = talking("dropped");
        forget();
        line.vanish();
        line.leave("ana", NOW);
        expect(leftChat("ana")).toBeUndefined();
        const next = lineOf("after");
        next.open("ana", NOW);
        expect(waiting(next)).toStrictEqual([]);
    });
});
