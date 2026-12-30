import { describe, expect, it } from "vite-plus/test";

import { proposeDraft } from "../voiceEntry";
import type { ModelOutput } from "../voiceEntry";
import { planFields } from "./voicePlan";
import type { SetField, StepOutput } from "./voiceStep";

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

const proposalOf = (plan: readonly StepOutput[]) => proposeDraft({ ...NOTHING, plan }, CONTEXT, "");
const planOf = (plan: readonly StepOutput[]) => proposalOf(plan).plan;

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

const money = (kind: StepOutput["kind"], set: Partial<Record<SetField, string>>): StepOutput => ({
    do: "add",
    find: [],
    kind,
    pick: "one",
    // SAFETY: the keys are `SetField`, which `entries` widens to string.
    set: Object.entries(set).map(([field, value]) => ({ field: field as SetField, value })),
});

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

    it("takes the place of an unsaved account even when its brand comes back another way", () => {
        const zinli = (brand: Partial<Record<SetField, string>>) => money("account", { merchant: "Zinli", ...brand });
        const planned = planOf([zinli({ brand: "Zinli", domain: "zinli.com" })]);
        expect(planned).toMatchObject([{ brand: { domain: "zinli.com", name: "Zinli" }, name: "Zinli" }]);
        const plan = [zinli({}), money("account", { merchant: "Belo" })];
        expect(proposeDraft({ ...NOTHING, plan }, CONTEXT, "", undefined, planned).changed).toStrictEqual([]);
        // A website that cannot be one costs the logo, never the account. The company can still be looked up.
        const unsure = planOf([zinli({ brand: "Zinli", domain: "not a website" })]);
        expect(unsure).toStrictEqual(planOf([zinli({})])?.map((step) => ({ ...step, company: "Zinli" })));
        expect(proposeDraft({ ...NOTHING, plan }, CONTEXT, "", undefined, unsure).changed).toStrictEqual([]);
        // All of what they call it is no company's name, and must not be looked up on the web.
        const label = "Chase Alice Personal Savings";
        expect(planOf([zinli({ brand: label, merchant: label })])).toMatchObject([{ name: label }]);
        expect(JSON.stringify(planOf([zinli({ brand: label, merchant: label })]))).not.toContain("company");
        // Said again it comes without the website, and must still read as the same transaction.
        expect(planOf([{ ...TAXI, set: [...TAXI.set, { field: "domain", value: "uber.com" }] }])).toStrictEqual(
            planOf([TAXI])
        );
    });

    it("tells the days pay arrives, and refuses the ones it cannot", () => {
        const patterns = (set: Partial<Record<SetField, string>>) => {
            const [step] = planOf([money("payday", { amount: "10", ...set })]) ?? [];
            return step?.do === "payday" ? step.pattern : "refused";
        };
        expect(patterns({ days: "31, 15" })).toStrictEqual({ first: 15, kind: "twice", second: 31 });
        expect(patterns({ days: "Friday", recurrence: "2 weeks" })).toStrictEqual({ kind: "fortnightly", weekday: 5 });
        // The 11th of September 2026 is a Friday.
        expect(patterns({ date: "2026-09-11", recurrence: "1 week" })).toStrictEqual({ kind: "weekly", weekday: 5 });
        expect(patterns({ date: "2026-09-11", recurrence: "1 month" })).toStrictEqual({ day: 11, kind: "monthly" });
        expect(patterns({ date: "2026-09-11" })).toBeNull();
        for (const set of [
            { days: "5 15 25" },
            { days: "40" },
            { days: "payday" },
            { days: "15", recurrence: "3 month" },
            { days: "15", recurrence: "2 week" },
            { days: "friday", recurrence: "1 month" },
        ]) {
            expect(patterns(set)).toBe("refused");
        }
    });

    it("keeps the name and the currency money was given, and never records a change as a new one", () => {
        const removed = {
            ...money("budget", {}),
            do: "delete",
            find: [{ field: "matching", value: "Comida" }],
        } as const;
        expect(planOf([removed])).toMatchObject([{ amount: null, categoryName: "Comida" }]);
        // The account may be in another currency than the ledger.
        expect(planOf([money("lent", { amount: "50", currency: "USD", merchant: "Ana" })])).toMatchObject([
            { currency: "USD" },
        ]);
        for (const kind of ["lent", "payday", "payment"] as const) {
            const set = { amount: "50", days: "15", merchant: "Ana" };
            expect(planOf([{ ...money(kind, set), do: "edit" }])).toBeUndefined();
        }
    });

    it("changes an account only in the ways it can undo, and a setting only to a value it has", () => {
        const matching = { field: "matching", value: "banesco" } as const;
        const renamed = { ...money("account", { merchant: "Nómina" }), do: "edit", find: [matching] } as const;
        expect(planOf([renamed])).toMatchObject([{ how: "rename", matching: "Banesco", name: "Nómina" }]);
        // A balance or a currency has its own screen, and is never dropped to do just the rest.
        expect(planOf([{ ...renamed, set: [...renamed.set, { field: "amount", value: "5" }] }])).toBeUndefined();
        expect(planOf([money("creditAccount", { amount: "lots", merchant: "Visa" })])).toBeUndefined();
        expect(planOf([{ ...TAXI, do: "archive", find: [matching] }])).toBeUndefined();
        const setting = (name: string, value: string) =>
            planOf([{ ...money("setting", { setting: name, value }), do: "edit" }]);
        expect(setting("currency", "ves")).toMatchObject([{ setting: "currency", value: "VES" }]);
        for (const [name, value] of [
            ["currency", "doubloons"],
            ["theme", "on"],
            ["reminders", "maybe"],
            ["aiConsent", "on"],
        ] as const) {
            expect(setting(name, value)).toBeUndefined();
        }
    });

    it("explains instead of doing, and points to the closest screen when it has no steps for that", () => {
        const guideOf = (...plan: StepOutput[]) => proposalOf(plan).guide;
        expect(proposalOf([money("guide", { topic: "budget" })])).toMatchObject({
            guide: { screen: null, topic: "budget" },
            miss: "unsupported",
        });
        expect(guideOf(money("guide", { screen: "deleted", topic: "teleport" }))).toStrictEqual({
            screen: "deleted",
            topic: null,
        });
        // An app that has no steps for the topic goes to the screen.
        expect(guideOf(money("guide", { screen: "settings", topic: "theme" }))).toStrictEqual({
            screen: "settings",
            topic: "theme",
        });
        expect(guideOf(money("guide", { topic: "teleport" }))).toBeUndefined();
        // Asked for something else as well, neither half is done or explained alone.
        const both = proposalOf([money("guide", { topic: "budget" }), TAXI]);
        expect([both.guide, both.plan]).toStrictEqual([undefined, undefined]);
    });

    it("opens a screen only when that is all that was asked, and to delete what holds entries", () => {
        const banks = money("screen", { screen: "banks" });
        const find = [{ field: "matching", value: "Banesco" }] as const;
        const deleted = { ...money("account", {}), do: "delete", find } as const;
        // Older apps read the miss.
        expect(proposalOf([banks])).toMatchObject({ miss: "unsupported", open: { screen: "banks" } });
        expect(proposalOf([deleted]).open).toStrictEqual({ accountName: "Banesco", screen: "account" });
        for (const plan of [[money("screen", { screen: "admin" })], [TAXI, banks], [TAXI, deleted]]) {
            const { open, plan: steps } = proposalOf(plan);
            expect([open, steps]).toStrictEqual([undefined, undefined]);
        }
    });

    it("carries over what was exchanged, and no amount in a currency it cannot tell", () => {
        const given = (currency: string) =>
            proposalOf([money("screen", { amount: "100", currency, screen: "exchange" })]).open?.given;
        expect(given("USD")).toStrictEqual({ amount: 100, currency: "USD" });
        expect(given("zorkmids")).toBeUndefined();
    });

    describe("a purchase in installments", () => {
        const purchaseOf = (set: Partial<Record<SetField, string>>) =>
            proposalOf([money("screen", { ...set, screen: "newInstallments" })]).open?.purchase;

        it("carries over all that was said", () => {
            expect(
                purchaseOf({
                    accountName: "Cashea",
                    amount: "300",
                    categoryName: "comida",
                    count: "6",
                    currency: "USD",
                    date: "2026-08-30",
                    merchant: "TV",
                    recurrence: "2 weeks",
                    upfront: "40%",
                })
            ).toStrictEqual({
                amount: 300,
                categoryName: "Comida",
                count: 6,
                currency: "USD",
                date: "2026-08-30",
                each: null,
                every: "days14",
                name: "TV",
                upfront: { share: 0.4 },
            });
        });

        it("opens the sheet when the model calls the purchase an expense, instead of filing one", () => {
            const step = money("expense", { amount: "300", count: "6", screen: "newInstallments" });
            expect(proposalOf([step])).toMatchObject({ open: { purchase: { amount: 300, count: 6 } } });
        });

        it("never takes what one installment is for the price", () => {
            expect(purchaseOf({ amount: "50", count: "6", each: "50" })).toMatchObject({ amount: null, each: 50 });
            expect(purchaseOf({ amount: "300", count: "6", each: "55" })).toMatchObject({ amount: 300, each: 55 });
        });

        it("drops the money of a currency it cannot tell, and says when none was named", () => {
            const said = { amount: "300", count: "6", each: "50", upfront: "100" };
            const none = { amount: null, currency: null, each: null, upfront: null };
            expect(purchaseOf({ ...said, currency: "zorkmids" })).toMatchObject({ ...none, count: 6 });
            expect(purchaseOf(said)).toMatchObject({ amount: 300, currency: null });
        });

        it("leaves out terms the app has no plan for instead of the nearest one", () => {
            const unknown = { count: "60", date: "2026-02-31", days: "5 20", recurrence: "1 month", upfront: "150%" };
            expect(purchaseOf({ ...unknown, merchant: "TV" })).toMatchObject({
                count: null,
                date: null,
                every: null,
                upfront: null,
            });
            expect(purchaseOf({ days: "31, 15" })).toMatchObject({ every: "fifteenthAndLast" });
            // Said, unlike an upfront nobody mentioned.
            expect(purchaseOf({ upfront: "0" })).toMatchObject({ upfront: { amount: 0 } });
        });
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
            money("budget", { amount: "300", categoryName: "Comida", recurrence: "1 week" }),
            { ...money("budget", { categoryName: "Comida" }), do: "delete" },
            money("goal", { accountName: "Banesco", amount: "1000", date: "2027-06-01", merchant: "Viaje" }),
            { ...money("goal", { amount: "1500" }), do: "edit", find: [{ field: "matching", value: "Viaje" }] },
            money("lent", { accountName: "Banesco", amount: "50", merchant: "Ana" }),
            money("payment", { merchant: "Cashea" }),
            money("payday", { amount: "1500", days: "30 15" }),
            money("payday", { amount: "700", days: "friday", recurrence: "2 week" }),
            money("creditAccount", { amount: "500", currency: "EUR", merchant: "Visa" }),
            { ...money("account", { merchant: "Caja" }), do: "edit", find: [{ field: "matching", value: "Efectivo" }] },
            { ...money("account", {}), do: "archive", find: [{ field: "matching", value: "Banesco" }] },
            money("category", { categoryName: "Comida", merchant: "Postres" }),
            {
                ...money("incomeCategory", { merchant: "Sueldo" }),
                do: "edit",
                find: [{ field: "matching", value: "Pagos" }],
            },
            { ...money("setting", { setting: "theme", value: "dark" }), do: "edit" },
        ]);
        expect(plan).toHaveLength(18);
        // SAFETY: the test is that these are steps again.
        expect(planOf(planFields(plan ?? []) as StepOutput[])).toStrictEqual(plan);
    });
});
