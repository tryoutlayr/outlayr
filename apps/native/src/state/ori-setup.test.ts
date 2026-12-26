import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { describe, expect, it, vi } from "vite-plus/test";

import { accountsRepo } from "@/data/accounts-core";
import { Meta } from "@/data/app-meta-core";
import { categoriesRepo } from "@/data/categories-core";
import { NO_PENDING_DELETES } from "@/data/deletion-plan";
import { readOriPlanLedger } from "@/data/ori-plan-ledger";
import { readOriSettings } from "@/data/ori-settings";
import type { Database } from "@/db/client";
import { transactionalDatabase } from "@/db/test-database";
import { DEFAULT_INSIGHTS_CALENDAR } from "@/domain/insights";
import { addsAccount, brandedRows, chosenWrites, resolveOriPlan, withBrand } from "@/domain/ori-plan";
import type { PlanBrands, PlanChoices, PlanReading, PlanRow } from "@/domain/ori-plan";
import type { AccountStep, CategoryStep, PlanStep, SettingStep } from "@/lib/cloud-ai";

import { saveOriPlan, undoOriPlan } from "./ori-plan";

vi.mock("@/lib/subscription-reminder-sync", () => ({ syncSubscriptionReminders: () => Effect.void }));
vi.mock("./surfaces-commands", () => ({ rearmInstallmentReminders: () => undefined }));

const NOW = new Date(Date.UTC(2026, 11, 24, 15));

const account = (over: Partial<AccountStep>): PlanStep => ({
    amount: null,
    currency: null,
    do: "account",
    how: "add",
    isCredit: false,
    matching: null,
    name: null,
    ...over,
});
const category = (over: Partial<CategoryStep>): PlanStep => ({
    do: "category",
    how: "add",
    income: false,
    matching: null,
    name: "Pets",
    parentName: null,
    ...over,
});
const setting = (name: SettingStep["setting"], value: string): PlanStep => ({ do: "setting", setting: name, value });

const run = Effect.runPromise;
const NONE: PlanChoices = new Map();

async function setUp() {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const db = transactionalDatabase({ foreignKeys: false });
    await run(accountsRepo.create(db, { currency: "USD", initialBalance: 1000, name: "Banesco" }));
    await run(accountsRepo.create(db, { currency: "USD", initialBalance: 100, name: "Zinli" }));
    await run(categoriesRepo.create(db, { color: "#888888", icon: "tag", income: false, name: "Food" }));
    const read = (steps: PlanStep[], locked = false) =>
        resolveOriPlan({
            calendar: DEFAULT_INSIGHTS_CALENDAR,
            context: { accounts: [], categories: [], currency: "USD" },
            language: "en",
            ledger: readOriPlanLedger(db, NOW, NO_PENDING_DELETES),
            locked,
            now: NOW,
            plan: steps,
        });
    const plan = (steps: PlanStep[], locked = false) => read(steps, locked).rows;
    const save = (rows: readonly PlanRow[]) => saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false);
    return { db, plan, read, save };
}

/** Every brand they ask about, accepted. */
const accepting = (reading: PlanReading) =>
    reading.rows
        .filter(addsAccount)
        .reduce<PlanBrands>((picks, { key, write }) => withBrand(reading, picks, key, write.maybe), new Map());
const accepted = (reading: PlanReading) => brandedRows(reading, accepting(reading));

const problems = (rows: readonly PlanRow[]) => rows.map((row) => row.problem?.kind ?? null);

const accountsIn = (db: Database) =>
    db.all(
        sql`SELECT name, kind, initialBalance, currency, archivedAt IS NOT NULL AS archived FROM accounts
            WHERE deletedAt IS NULL ORDER BY name`
    );
const categoriesIn = (db: Database) =>
    db.all(
        sql`SELECT c.name, p.name AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parentId
            WHERE c.deletedAt IS NULL ORDER BY c.name`
    );

describe("accounts, categories and settings Ori changes", () => {
    it("does everything that was asked, and Undo leaves the app as it was", async () => {
        const { db, plan, save } = await setUp();
        const state = () => [accountsIn(db), categoriesIn(db), readOriSettings(db)];
        const before = state();
        const rows = plan([
            setting("currency", "EUR"),
            setting("hideAmounts", "on"),
            setting("reminders", "on"),
            setting("theme", "dark"),
            account({ amount: 500, isCredit: true, name: "Visa" }),
            account({ how: "rename", matching: "banesco", name: "Banesco Nómina" }),
            account({ how: "archive", matching: "Zinli" }),
            category({ name: "Coffee", parentName: "food" }),
            category({ how: "rename", matching: "Food", name: "Meals" }),
        ]);
        expect(problems(rows).filter(Boolean)).toStrictEqual([]);
        const done = await run(save(rows));
        expect(state()).toStrictEqual([
            [
                { archived: 0, currency: "USD", initialBalance: 1000, kind: "asset", name: "Banesco Nómina" },
                // Read before the currency changed, so it stays in the one the row showed.
                { archived: 0, currency: "USD", initialBalance: -500, kind: "liability", name: "Visa" },
                { archived: 1, currency: "USD", initialBalance: 100, kind: "asset", name: "Zinli" },
            ],
            [
                { name: "Coffee", parent: "Meals" },
                { name: "Meals", parent: null },
            ],
            { budgetAlerts: null, currency: "EUR", hideAmounts: "on", reminders: "on", theme: "dark" },
        ]);
        await run(undoOriPlan(db, done));
        expect(state()).toStrictEqual(before);
    });

    it("keeps the brand picked by hand when the plan is read again, and never takes a name already in use", async () => {
        const { db, read, save } = await setUp();
        const steps = [account({ name: "ugly clash" }), account({ name: "Velo" })];
        const picks = accepting(read(steps));
        expect(brandedRows(read(steps), picks)).toMatchObject([{ name: "UglyCash" }, { name: "Belo" }]);
        // Another phone took the name since: the logo stays and the account can still be saved.
        await run(accountsRepo.create(db, { currency: "USD", name: "Ugly Cash" }));
        await run(save(brandedRows(read([...steps, account({ name: "Cash" })]), picks)));
        expect(accountsIn(db)).toMatchObject([
            { name: "Banesco" },
            { name: "Belo" },
            { name: "Cash" },
            { name: "Ugly Cash" },
            { name: "Zinli" },
            { name: "ugly clash" },
        ]);
    });

    it("keeps a corrected name when the next sentence comes without the guess that asked about it", async () => {
        const { read } = await setUp();
        const guess = { domain: "zorro.example", name: "Zorro Bank" };
        const picks = accepting(read([account({ brand: guess, name: "Soro bang" })]));
        const later = read([account({ name: "Soro bang" }), account({ name: "Cash" })]);
        expect(brandedRows(later, picks)).toMatchObject([{ name: "Zorro Bank" }, { name: "Cash" }]);
    });

    it("never leaves two accounts with one name", async () => {
        const { plan, read } = await setUp();
        expect(problems(plan([account({ name: "Ugly Cash" }), account({ name: "UglyCash" })]))).toStrictEqual([
            null,
            "nameTaken",
        ]);
        const both = accepted(read([account({ name: "ugly clash" }), account({ name: "uglyclashh" })]));
        expect(both.map(({ name }) => name)).toStrictEqual(["UglyCash", "uglyclashh"]);
    });

    it("does not offer a brand that would take a free plan past its installment apps", async () => {
        const { db, read } = await setUp();
        const klarno = [account({ isCredit: true, name: "Klarno" })];
        expect(accepted(read(klarno, true))).toMatchObject([{ name: "Klarna" }]);
        await run(accountsRepo.create(db, { currency: "USD", kind: "liability", name: "Affirm" }));
        await run(accountsRepo.create(db, { currency: "USD", kind: "liability", name: "Afterpay" }));
        expect(accepted(read(klarno, true))).toMatchObject([{ name: "Klarno", problem: null }]);
    });

    it("refuses a second account that only writes the same brand another way", async () => {
        const { db, plan } = await setUp();
        await run(accountsRepo.create(db, { currency: "USD", name: "UglyCash" }));
        expect(problems(plan([account({ name: "ugly cash" })]))).toStrictEqual(["nameTaken"]);
        // Asking about it would only lead to a name they cannot use.
        expect(plan([account({ name: "ugly clash" })])).toMatchObject([{ write: { maybe: null } }]);
    });

    it("leaves a setting alone on Undo once it was changed again by hand", async () => {
        const { db, plan, save } = await setUp();
        const done = await run(save(plan([setting("theme", "dark"), setting("hideAmounts", "on")])));
        await run(Meta.set(db, "colorScheme", 1));
        await run(undoOriPlan(db, done));
        expect(readOriSettings(db)).toMatchObject({ hideAmounts: "off", theme: "light" });
    });

    it("says why it cannot, instead of making a second one or touching a person's debt", async () => {
        const { db, plan } = await setUp();
        await run(accountsRepo.create(db, { currency: "USD", kind: "person", name: "Ana" }));
        const read = [
            account({ name: "BANESCO" }),
            account({ how: "rename", matching: "Zinli", name: "Banesco" }),
            account({ how: "archive", matching: "Ana" }),
            category({ name: "food" }),
            category({ name: "Coffee", parentName: "Drinks" }),
            category({ how: "rename", matching: "Food", name: "Food" }),
            setting("currency", "USD"),
            setting("budgetAlerts", "on"),
        ].map((step) => problems(plan([step]))[0]);
        expect(read).toStrictEqual([
            "nameTaken",
            "nameTaken",
            "unknownAccount",
            "nameTaken",
            "unknownCategory",
            "same",
            "same",
            "notHere",
        ]);
    });

    it("offers both categories when one name is used for spending and for income", async () => {
        const { db, plan } = await setUp();
        await run(categoriesRepo.create(db, { color: "#888888", icon: "gift", income: true, name: "Gifts" }));
        await run(categoriesRepo.create(db, { color: "#888888", icon: "gift-card", income: false, name: "Gifts" }));
        const rows = plan([category({ how: "rename", income: true, matching: "gifts", name: "Presents" })]);
        expect(rows).toHaveLength(2);
        expect(chosenWrites({ choices: NONE, rows })).toStrictEqual([]);
    });

    it("does not say it added a category that a renamed built-in one still stands for", async () => {
        const { db, plan, save } = await setUp();
        await run(save(plan([category({ name: "Coffee" })])));
        await run(save(plan([category({ how: "rename", matching: "Coffee", name: "Brews" })])));
        expect(categoriesIn(db)).toStrictEqual([
            { name: "Brews", parent: null },
            { name: "Food", parent: null },
        ]);
        expect(problems(plan([category({ name: "Coffee", parentName: "Food" })]))).toStrictEqual(["nameTaken"]);
    });

    it("counts installment apps renamed into plain accounts one after the other", async () => {
        const { db, plan } = await setUp();
        for (const name of ["Cashea", "Krece"]) {
            await run(accountsRepo.create(db, { currency: "USD", kind: "liability", name }));
        }
        await run(accountsRepo.create(db, { currency: "USD", name: "Third" }));
        const rows = plan(
            [
                account({ how: "rename", matching: "Cashea", name: "Visa" }),
                account({ how: "rename", matching: "Krece", name: "Mastercard" }),
            ],
            true
        );
        expect(problems(rows)).toStrictEqual([null, "needsPro"]);
    });

    it("counts new accounts against the free plan together, with the people new debts add", async () => {
        const { db, plan } = await setUp();
        const lent = {
            accountName: null,
            categoryName: null,
            currency: null,
            date: "2026-12-24",
            details: null,
        } as const;
        const rows = plan(
            [
                account({ name: "Third" }),
                { ...lent, amount: 5, do: "debt", person: "Ana", verb: "lent" },
                account({ name: "Fifth" }),
            ],
            true
        );
        expect(problems(rows)).toStrictEqual([null, null, "needsPro"]);
        const writes = chosenWrites({ choices: NONE, rows });
        await run(accountsRepo.create(db, { currency: "USD", name: "Meanwhile" }));
        expect(Exit.isFailure(await Effect.runPromiseExit(saveOriPlan(db, writes, true)))).toBeTruthy();
    });

    it("saves none of it when a setting or a name changed after it was read", async () => {
        const { db, plan, save } = await setUp();
        const rows = plan([account({ name: "Visa" }), setting("theme", "dark")]);
        await run(Meta.set(db, "colorScheme", 1));
        expect(Exit.isFailure(await Effect.runPromiseExit(save(rows)))).toBeTruthy();
        const again = plan([account({ name: "Visa" })]);
        await run(accountsRepo.create(db, { currency: "USD", name: "visa" }));
        expect(Exit.isFailure(await Effect.runPromiseExit(save(again)))).toBeTruthy();
        expect(accountsIn(db)).toHaveLength(3);
    });
});
