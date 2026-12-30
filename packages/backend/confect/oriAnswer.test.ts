import type { ModelMessage } from "@tanstack/ai";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerContext } from "./lib/ledgerPrompt";
import { answerWriter } from "./lib/oriAnswer";
import { droppedBy } from "./lib/oriChanges";
import { historyOf } from "./lib/oriHistory";
import type { OriHistory } from "./lib/oriHistory";
import type { OriAnswer } from "./lib/oriMessage";
import type { ModelOutput } from "./voiceEntry";
import { proposeDraft } from "./voiceEntry";

const context: LedgerContext = {
    accounts: ["Cash", "Checking"],
    categoryTree: [{ children: ["Coffee"], name: "Food" }],
    currency: "USD",
    language: "en-US",
    today: "2026-12-27",
};
const nothing: OriHistory = { previous: null, shown: { changes: [] } };

const add = (merchant: string, amount: number) => ({
    do: "add" as const,
    find: [],
    kind: "expense" as const,
    pick: "one" as const,
    set: [
        { field: "amount" as const, value: String(amount) },
        { field: "merchant" as const, value: merchant },
    ],
});

// In the order the model writes them.
const planned = (plan: ModelOutput["plan"], correction = false): ModelOutput => ({
    found: false,
    correction,
    fields: [],
    accountName: null,
    amount: null,
    categoryName: null,
    currency: null,
    date: null,
    details: null,
    domain: null,
    kind: null,
    merchant: null,
    plan,
    recurrence: null,
    toAccountName: null,
});

/** Runs a whole answer through the writer the way the model's stream does. */
function answer(output: ModelOutput, history: OriHistory) {
    let ids = 0;
    const writer = answerWriter(context, "", history, () => {
        ids += 1;
        return `new-${ids}`;
    });
    const { plan = [], ...fields } = output;
    const written = Object.entries(fields);
    const events = [
        ...written.map((_, at) => ({ fields: Object.fromEntries(written.slice(0, at + 1)), items: {} })),
        ...plan.map((_, at) => ({ fields, items: { plan: plan.slice(0, at + 1) } })),
    ];
    const text = events.map((event) => writer.write({ ...event, type: "fields" })).join("");
    const proposed = proposeDraft(output, context, "", history.previous?.draft, history.planned);
    return { final: writer.finish(proposed), text };
}

const names = ({ changes = [] }: OriAnswer) => changes.map(({ id, replaces }) => [id, replaces]);

const said = (content: string): ModelMessage => ({ content, role: "user" });
const answered = (data: OriAnswer, outcomes: Record<string, string> = {}): ModelMessage => ({
    content: "",
    metadata: { ori: { outcomes } },
    role: "assistant",
    structuredOutput: { data, raw: "", status: "complete", type: "structured-output" },
});

describe("answerWriter", () => {
    it("never changes a change it already showed", () => {
        const { final, text } = answer(planned([add("Bakery", 3), add("Taxi", 12)]), nothing);
        expect(JSON.parse(`${text}]}`).changes).toStrictEqual(final.changes);
    });

    it("shows an amount only once its currency is known", () => {
        const writer = answerWriter(context, "coffee 4 euros", nothing, () => "draft");
        const { correction, fields } = planned(undefined);
        const start = { correction, fields: [...fields, "amount"], found: true, kind: "expense" };
        const before = writer.write({ fields: { ...start, amount: 4 }, items: {}, type: "fields" });
        expect(before).not.toContain('"amount"');
        const after = writer.write({ fields: { ...start, amount: 4, currency: "EUR" }, items: {}, type: "fields" });
        expect(after).toContain('"amount":4');
    });
});

describe("naming a corrected list", () => {
    const first = answer(planned([add("Bakery", 3), add("Taxi", 12)]), nothing).final;
    const history = historyOf([said("bakery 3 and taxi 12"), answered(first)]);

    it("keeps the name of a change left alone and links the one that changed", () => {
        const { final, text } = answer(planned([add("Bakery", 3), add("Taxi", 15)], true), history);
        expect(names(final)).toStrictEqual([
            ["new-1", undefined],
            [expect.any(String), "new-2"],
        ]);
        expect(JSON.parse(`${text}]}`).changes).toStrictEqual(final.changes);
        expect(droppedBy(final, history.shown)).toStrictEqual(["new-2"]);
    });

    it("gives a new list its own names while the earlier one still waits", () => {
        const { final } = answer(planned([add("Taxi", 40)]), history);
        expect(final.changed).toBeUndefined();
        expect(names(final)[0]?.[1]).toBeUndefined();
        expect(droppedBy(final, history.shown)).toStrictEqual([]);
    });
});

describe("historyOf", () => {
    it("leaves out what was saved, so a correction cannot offer it again", () => {
        const { final } = answer(planned([add("Bakery", 3), add("Taxi", 12)]), nothing);
        const { planned: waiting, shown } = historyOf([said("both"), answered(final, { "new-1": "saved" })]);
        expect(shown.changes.map(({ id }) => id)).toStrictEqual(["new-2"]);
        expect(waiting).toHaveLength(1);
    });
});
