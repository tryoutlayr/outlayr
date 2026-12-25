import { describe, expect, it } from "vite-plus/test";

import { proposeDraft } from "../voiceEntry";
import type { ModelOutput } from "../voiceEntry";
import { planFields } from "./voicePlan";
import type { StepOutput } from "./voicePlan";

const CONTEXT = {
    accounts: ["Banesco", "Efectivo"],
    categoryTree: [{ children: ["Café"], name: "Comida" }],
    currency: "USD",
    today: "2026-09-03",
};

const NOTHING: ModelOutput = {
    accountName: null,
    amount: null,
    categoryName: null,
    correction: false,
    currency: null,
    date: null,
    details: null,
    domain: null,
    fields: [],
    found: false,
    kind: null,
    merchant: null,
    recurrence: null,
    toAccountName: null,
};

const planOf = (plan: readonly StepOutput[]) => proposeDraft({ ...NOTHING, plan }, CONTEXT, "").plan;

const DELETE: StepOutput = { do: "delete", find: [], kind: "expense", pick: "all", set: [] };
const TAXI: StepOutput = {
    do: "add",
    find: [],
    kind: "expense",
    pick: "one",
    set: [
        { field: "amount", value: "12.5" },
        { field: "merchant", value: "Taxi" },
    ],
};

describe("plan steps", () => {
    it("refuses a delete with no limits, or with one it cannot read, instead of reaching more entries", () => {
        expect(planOf([DELETE])).toBeUndefined();
        const uber = { field: "matching", value: "Uber" } as const;
        for (const unreadable of [
            { field: "period", value: "recently" } as const,
            { field: "period", value: "2026-02-31 2026-03-02" } as const,
            { field: "period", value: "day -90" } as const,
            { field: "amount", value: "ten" } as const,
            { field: "amount", value: " " } as const,
            { field: "matching", value: "Taxi" } as const,
        ]) {
            expect(planOf([{ ...DELETE, find: [uber, unreadable] }])).toBeUndefined();
        }
        expect(planOf([{ ...DELETE, find: [uber] }])).toHaveLength(1);
        // Not every Uber: the phone answers that there is no such category.
        expect(planOf([{ ...DELETE, find: [uber, { field: "categoryName", value: "Viajes" }] }])).toMatchObject([
            { find: { categoryName: "Viajes", matching: "Uber" } },
        ]);
        expect(planOf([{ ...DELETE, pick: "last" }])).toHaveLength(1);
    });

    it("carries out nothing when one of the things asked for cannot be told", () => {
        expect(planOf([TAXI])).toHaveLength(1);
        expect(planOf([TAXI, { ...TAXI, set: [{ field: "merchant", value: "Coffee" }] }])).toBeUndefined();
        expect(
            planOf([TAXI, { ...TAXI, set: [...TAXI.set, { field: "currency", value: "doubloons" }] }])
        ).toBeUndefined();
        expect(planOf([TAXI, { ...DELETE, do: "edit", pick: "last" }])).toBeUndefined();
        const moved = { ...DELETE, do: "edit", pick: "last", set: [{ field: "date", value: "2026-02-31" }] } as const;
        expect(planOf([moved])).toBeUndefined();
    });

    it("takes the place of the unsaved plan it holds, so nothing is saved twice or lost", () => {
        const lunch = { ...TAXI, set: [{ field: "amount", value: "8" }] } as const;
        const uber = { ...DELETE, find: [{ field: "matching", value: "Uber" }] } as const;
        const planned = planOf([TAXI, TAXI, uber]);
        const changedBy = (plan: readonly StepOutput[]) =>
            proposeDraft({ ...NOTHING, plan }, CONTEXT, "", undefined, planned).changed;
        expect(planned).toHaveLength(3);
        expect(changedBy([TAXI, uber, TAXI, lunch])).toStrictEqual([]);
        // One of the two taxis is not there.
        expect(changedBy([TAXI, uber, lunch])).toBeUndefined();
    });

    it("hands a plan back to the model in the shape it reads, losing nothing", () => {
        const plan = planOf([
            { ...TAXI, set: [...TAXI.set, { field: "recurrence", value: "2 weeks" }] },
            {
                ...TAXI,
                kind: "transfer",
                set: [
                    { field: "amount", value: "50" },
                    { field: "accountName", value: "Banesco" },
                    { field: "toAccountName", value: "Efectivo" },
                ],
            },
            {
                do: "edit",
                find: [
                    { field: "categoryName", value: "Café" },
                    { field: "period", value: "month -1" },
                ],
                kind: "entry",
                pick: "one",
                set: [
                    { field: "amount", value: "9" },
                    { field: "currency", value: "USD" },
                ],
            },
            { ...DELETE, find: [{ field: "period", value: "2026-08-01 2026-08-15" }] },
        ]);
        expect(plan).toHaveLength(4);
        // SAFETY: the test is that these are steps again.
        expect(planOf(planFields(plan ?? []) as StepOutput[])).toStrictEqual(plan);
    });
});
