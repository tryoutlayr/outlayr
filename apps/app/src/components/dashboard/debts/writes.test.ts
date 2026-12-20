import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { ledgerGlance } from "@outlayr/money/ledger-view";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import { accountRow, categoryRow, docOf, ledgerBooks } from "../../../lib/test-ledger";
import { accountRows } from "../accounts/model";
import type { Move, MoveState } from "./dialog-support";
import { debtsModel } from "./model";
import { newDebtWriteRows } from "./new-debt-write";
import type { NewDebtEntry } from "./new-debt-write";

const NOW = Date.parse("2026-12-19T15:00:00Z");
const envelope = (localId: string) => ({
    deletedAt: null,
    deviceId: "device",
    localId,
    seq: 1,
    updatedAt: 0,
    userId: "owner",
});

const livePlan = (targetDay: number) =>
    docOf<"savingsGoals">({
        ...envelope("plan-live"),
        accountId: "casa",
        currency: "USD",
        dateCreated: Date.parse("2026-12-10T12:00:00Z"),
        exchangeRate: null,
        name: "Casa Norte",
        sortOrder: 0,
        startAmount: -180,
        startAmountUsd: -180,
        targetAmount: 0,
        targetAmountUsd: 0,
        targetDate: targetDay,
    });

function casa(balance: number, goals: readonly Doc<"savingsGoals">[] = []) {
    const books = ledgerBooks({
        accounts: [
            accountRow({
                ...envelope("casa"),
                currency: "USD",
                initialBalance: balance,
                initialBalanceDate: Date.parse("2026-12-01T12:00:00Z"),
                initialBalanceUsd: balance,
                kind: "person",
                name: "Casa Norte",
            }),
        ],
        appMeta: [{ key: "timeZone", value: "UTC" }],
        categories: [
            categoryRow({ ...envelope("home"), income: false, localId: "home", name: "Home" }),
            categoryRow({ ...envelope("sales"), income: true, localId: "sales", name: "Sales" }),
        ],
        savingsGoals: goals,
    });
    const ledger = prepareLedger(books, NOW);
    const rows = accountRows(ledger, ledgerGlance(books, NOW));
    const model = debtsModel(ledger, rows);
    const person = [...model.owesYou, ...model.youOwe, ...model.settled].find((row) => row.account.id === "casa");
    if (!person) {
        throw new Error("missing person");
    }
    return { ledger, person };
}

function moveOn(day: string): Move {
    const state: MoveState = { accountId: null, cross: undefined, dateInvalid: false, day, usd: null };
    return {
        account: null,
        cross: 0,
        crossAmount: 0,
        crossByHand: false,
        crossed: false,
        dateInvalid: { current: false },
        needsUsd: false,
        set: () => undefined,
        setDateInvalid: () => undefined,
        state,
        usd: null,
    };
}

function entryOf(person: ReturnType<typeof casa>["person"], change: Partial<NewDebtEntry>): NewDebtEntry {
    return {
        amount: 45,
        categoryId: "home",
        currency: "USD",
        move: moveOn("2026-12-19"),
        name: "Casa Norte",
        note: "",
        person,
        planCapFull: false,
        planChoice: null,
        planDay: "2026-12-25",
        usd: null,
        verb: "bought",
        ...change,
    };
}

describe("new debt writes", () => {
    it("blocks a retained pay-by date when switching to someone without a plan at the cap", () => {
        const { ledger, person } = casa(-20);
        const entry = entryOf(person, { planCapFull: true });
        expect(newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW)).toStrictEqual({ problem: "planCap" });
    });

    it("plans a sold-on-credit entry for the whole owes-you balance", () => {
        const { ledger, person } = casa(140);
        const entry = entryOf(person, {
            amount: 60,
            categoryId: "sales",
            verb: "sold",
        });
        const result = newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW);
        if ("problem" in result) {
            throw new Error(`unexpected problem: ${result.problem}`);
        }
        const planRow = result.rows.find((row) => row.table === "savingsGoals");
        expect(planRow).toMatchObject({
            localId: "goal-new",
            table: "savingsGoals",
        });
        if (planRow?.table !== "savingsGoals") {
            throw new Error("missing plan row");
        }
        expect(planRow.fields).toMatchObject({
            accountId: "casa",
            currency: "USD",
            startAmount: 200,
            targetAmount: 0,
            targetDate: Date.parse("2026-12-25T00:00:00Z"),
        });
        expect(result.rows.some((row) => row.table === "transactions")).toBe(true);
    });

    it("dates an on-credit entry on the day picked, not today", () => {
        const { ledger, person } = casa(-20);
        const entry = entryOf(person, { move: moveOn("2026-12-15"), planDay: null });
        const result = newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW);
        if ("problem" in result) {
            throw new Error(`unexpected problem: ${result.problem}`);
        }
        const spend = result.rows.find((row) => row.table === "transactions");
        if (spend?.table !== "transactions") {
            throw new Error("missing transaction row");
        }
        expect(spend.fields.date).toBe(Date.parse("2026-12-15T15:00:00Z"));
    });

    it("keeps the running plan untouched when Keep is chosen", () => {
        const { ledger, person } = casa(-180, [livePlan(Date.parse("2026-12-29T12:00:00Z"))]);
        const entry = entryOf(person, { planChoice: "keep" });
        const result = newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW);
        if ("problem" in result) {
            throw new Error(`unexpected problem: ${result.problem}`);
        }
        expect(result.rows.some((row) => row.table === "savingsGoals")).toBe(false);
        expect(result.rows.some((row) => row.table === "transactions")).toBe(true);
    });

    it("re-targets the running plan for the full new balance when Move is chosen", () => {
        const { ledger, person } = casa(-180, [livePlan(Date.parse("2026-12-29T12:00:00Z"))]);
        const entry = entryOf(person, { planChoice: "move" });
        const result = newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW);
        if ("problem" in result) {
            throw new Error(`unexpected problem: ${result.problem}`);
        }
        const plans = result.rows.filter((row) => row.table === "savingsGoals");
        expect(plans).toHaveLength(1);
        expect(plans[0]).toMatchObject({ localId: "plan-live", table: "savingsGoals" });
        if (plans[0]?.table !== "savingsGoals") {
            throw new Error("missing plan row");
        }
        expect(plans[0].fields).toMatchObject({
            startAmount: -180,
            targetDate: Date.parse("2026-12-25T00:00:00Z"),
        });
        expect(result.rows.some((row) => row.table === "transactions")).toBe(true);
    });

    it("starts a plan for the other side when the entry carries the balance across zero", () => {
        const { ledger, person } = casa(-180, [livePlan(Date.parse("2026-12-29T12:00:00Z"))]);
        const entry = entryOf(person, { amount: 250, categoryId: "sales", verb: "sold" });
        const result = newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW);
        if ("problem" in result) {
            throw new Error(`unexpected problem: ${result.problem}`);
        }
        const plans = result.rows.filter((row) => row.table === "savingsGoals");
        expect(plans.map((row) => [row.localId, row.deletedAt !== null])).toStrictEqual([
            ["plan-live", true],
            ["goal-new", false],
        ]);
        expect(plans[1]?.fields).toMatchObject({ startAmount: 70, targetDate: Date.parse("2026-12-25T00:00:00Z") });
    });

    it("refuses to write the movement until Keep or Move is picked", () => {
        const { ledger, person } = casa(-180, [livePlan(Date.parse("2026-12-29T12:00:00Z"))]);
        const entry = entryOf(person, { planChoice: null });
        expect(newDebtWriteRows(ledger, entry, "casa", "goal-new", NOW)).toStrictEqual({
            problem: "choiceRequired",
        });
    });
});
