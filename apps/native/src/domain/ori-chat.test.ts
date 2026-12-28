import type { UIMessage } from "@tanstack/ai-react";
import { describe, expect, it } from "vite-plus/test";

import type { PlanStep } from "@/lib/cloud-ai";

import { readChat, withSaved } from "./ori-chat";
import type { ChatFacts } from "./ori-chat";

const spend = (merchant: string, amount: number): PlanStep => ({
    do: "add",
    draft: {
        accountName: null,
        amount,
        categoryName: null,
        currency: null,
        date: "2026-12-27",
        details: null,
        domain: null,
        income: false,
        kind: "entry",
        merchant,
        recurrence: null,
    },
});

const said = (id: string): UIMessage => ({ id, parts: [{ content: `words of ${id}`, type: "text" }], role: "user" });

interface Proposal {
    readonly changed?: readonly string[];
    readonly changes: readonly { readonly id: string; readonly replaces?: string; readonly step: PlanStep }[];
}

const reply = (id: string, data: Proposal): UIMessage => ({
    id,
    parts: [
        { data: { draft: null, miss: "unsupported", ...data }, raw: "", status: "complete", type: "structured-output" },
    ],
    role: "assistant",
});

const writing = (id: string, partial: { readonly changes?: readonly object[] }): UIMessage => ({
    id,
    parts: [{ partial, raw: "", status: "streaming", type: "structured-output" }],
    role: "assistant",
});

const FACTS: ChatFacts = {
    failures: new Map(),
    hidden: new Set(),
    outcomes: new Map(),
    stopped: new Set(),
    working: false,
};

const COFFEE = { id: "coffee", step: spend("Coffee", 4) };
const TAXI = { id: "taxi", step: spend("Taxi", 12) };
const FIRST = [said("one"), reply("a", { changes: [COFFEE, TAXI] })];

const waitingIn = (messages: readonly UIMessage[], facts: Partial<ChatFacts> = {}) =>
    readChat(messages, { ...FACTS, ...facts }).waiting.map(({ id, key }) => [id, key]);

describe("reading a chat", () => {
    it("keeps the row of a corrected change, and drops what the correction left out", () => {
        const corrected = [
            ...FIRST,
            said("two"),
            reply("b", { changed: [], changes: [{ id: "taxi2", replaces: "taxi", step: spend("Taxi", 15) }] }),
        ];
        // The server puts down what a correction replaced as dropped.
        const { turns, waiting } = readChat(corrected, { ...FACTS, outcomes: new Map([["taxi", "dropped"]]) });
        expect(waiting.map(({ before, id, key }) => ({ before, id, key }))).toStrictEqual([
            { before: TAXI.step, id: "taxi2", key: "taxi" },
        ]);
        expect(turns.map((turn) => turn.reply)).toMatchObject([
            { changes: [{ fate: "dropped", id: "coffee" }] },
            { changes: [{ fate: "waiting" }], touched: [{ how: "removed" }, { how: "changed" }] },
        ]);
    });

    it("adds a new change to the ones that wait, and never offers a saved one again", () => {
        const more = [...FIRST, said("two"), reply("b", { changes: [{ id: "bread", step: spend("Bread", 3) }] })];
        expect(waitingIn(more, { outcomes: new Map([["coffee", "saved"]]) })).toStrictEqual([
            ["taxi", "taxi"],
            ["bread", "bread"],
        ]);
    });

    it("lets each message speak only for the changes it brought", () => {
        const BREAD = { id: "bread", step: spend("Bread", 3) };
        const more = [...FIRST, said("two"), reply("b", { changes: [COFFEE, TAXI, BREAD] })];
        const outcomes = new Map(["coffee", "taxi", "bread"].map((id) => [id, "saved"] as const));
        expect(readChat(more, { ...FACTS, outcomes }).turns.map((turn) => turn.reply)).toMatchObject([
            { changes: [{ id: "coffee" }, { id: "taxi" }] },
            { changes: [{ id: "bread" }] },
        ]);
    });

    // A correction repeats the list from its top, so the changes further down are not there yet.
    it("removes nothing while a correction is still being written", () => {
        const half = [...FIRST, said("two"), writing("b", { changes: [{ ...COFFEE }] })];
        expect(waitingIn(half, { working: true })).toStrictEqual([
            ["coffee", "coffee"],
            ["taxi", "taxi"],
        ]);
    });

    it("puts the changes back as they were when a correction fails or is stopped", () => {
        const change = { id: "coffee2", replaces: "coffee", step: spend("Coffee", 5) };
        const broken = [...FIRST, said("two"), writing("b", { changes: [change] })];
        const before = [
            ["coffee", "coffee"],
            ["taxi", "taxi"],
        ];
        expect(waitingIn(broken, { working: true })[0]).toStrictEqual(["coffee2", "coffee"]);
        expect(waitingIn(broken, { failures: new Map([["two", "offline"]]) })).toStrictEqual(before);
        expect(waitingIn(broken, { stopped: new Set(["two"]) })).toStrictEqual(before);
    });

    it("never says a change was dropped while its correction arrives, and gives it back when that one ends early", () => {
        const change = { id: "coffee2", replaces: "coffee", step: spend("Coffee", 5) };
        const arriving = [...FIRST, said("two"), writing("b", { changes: [change] })];
        const fates = (facts: Partial<ChatFacts>) => {
            const first = readChat(arriving, { ...FACTS, ...facts }).turns[0]?.reply;
            return first?.kind === "changed" ? first.changes.map(({ fate, id }) => [id, fate]) : first;
        };
        const back = [
            ["coffee", "waiting"],
            ["taxi", "waiting"],
        ];
        expect(fates({ working: true })).toStrictEqual([["taxi", "waiting"]]);
        expect(fates({ failures: new Map([["two", "offline"]]) })).toStrictEqual(back);
        expect(fates({ stopped: new Set(["two"]) })).toStrictEqual(back);
    });

    it("reads a reply stopped before this launch, or on another phone, as stopped", () => {
        const asked = { ...said("two"), metadata: { ori: { stopped: true } } };
        const { turns } = readChat([...FIRST, asked, said("three")], FACTS);
        expect(turns.slice(1).map((turn) => turn.reply.kind)).toStrictEqual(["stopped", "failed"]);
    });

    it("offers nothing to save from an answer the server could not store, even when all of it arrived", () => {
        const { turns, waiting } = readChat(FIRST, { ...FACTS, failures: new Map([["one", "provider"]]) });
        expect(turns[0]?.reply).toStrictEqual({ kind: "failed", reason: "provider" });
        expect(waiting).toStrictEqual([]);
    });

    it("keeps the turns that came after the saved chat was read", () => {
        const now = [said("one"), writing("a", {}), said("two"), writing("b", {})];
        expect(withSaved(now, FIRST).map(({ id }) => id)).toStrictEqual(["one", "a", "two", "b"]);
        expect(readChat(withSaved(now, FIRST), { ...FACTS, working: true }).turns[0]?.reply.kind).toBe("changed");
    });
});
