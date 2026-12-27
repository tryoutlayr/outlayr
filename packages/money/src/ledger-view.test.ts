import { describe, expect, it } from "vite-plus/test";

import { BUDGET_TYPE } from "./budget-window";
import { ledgerOverview } from "./ledger-view";
import type { LedgerRows } from "./ledger-view";
import { RECURRING_TYPE } from "./recurrence";

const NO_BOOKS: LedgerRows = {
    accounts: [],
    appMeta: [],
    budgets: [],
    categories: [],
    exchangeRates: [],
    installmentPlans: [],
    installments: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    transactionSplits: [],
    transactions: [],
    transfers: [],
};

type Entry = LedgerRows["transactions"][number];

const entry = (note: string, row: Partial<Entry> = {}): Entry => ({
    accountId: null,
    amount: 12,
    amountUsd: 12,
    categoryId: null,
    currency: "USD",
    customColor: null,
    date: Date.UTC(2026, 9, 9, 15),
    day: Date.UTC(2026, 9, 9),
    deletedAt: null,
    emoji: null,
    exchangeRate: null,
    exchangeRateType: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    income: false,
    localId: `owner-${note}`,
    note,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: RECURRING_TYPE.none,
    seq: 1,
    ...row,
});

const zone = (value: string) => [{ key: "timeZone", value }];

const chase: LedgerRows["accounts"][number] = {
    currency: "USD",
    customColor: null,
    deletedAt: null,
    emoji: null,
    icon: null,
    imageColor: null,
    imageKey: "photos/chase.webp",
    initialBalance: 0,
    localId: "chase",
    name: "Chase",
    sortOrder: 0,
};

const category = (localId: string): LedgerRows["categories"][number] => ({
    color: null,
    deletedAt: null,
    emoji: null,
    icon: null,
    localId,
    name: localId,
    parentId: null,
});

const part = (categoryId: string, amount: number, deletedAt: number | null = null) => ({
    amount,
    categoryId,
    deletedAt,
    transactionId: "owner-groceries run",
});

describe("ledgerOverview", () => {
    it("leaves entries that have not happened yet out of the log", () => {
        const now = Date.UTC(2026, 9, 10);
        const { log } = ledgerOverview(
            { ...NO_BOOKS, transactions: [entry("mine"), entry("rent", { date: now + 86_400_000 })] },
            now
        );

        expect(log.flatMap((day) => day.rows.map((row) => row.note))).toStrictEqual(["mine"]);
    });

    it("dates an entry on the owner's wall clock, with its account", () => {
        const {
            log: [first],
        } = ledgerOverview(
            {
                ...NO_BOOKS,
                accounts: [chase],
                appMeta: zone("America/Caracas"),
                transactions: [
                    entry("late dinner", {
                        accountId: "chase",
                        date: Date.UTC(2026, 9, 9, 2, 30),
                        day: Date.UTC(2026, 9, 8, 4),
                    }),
                ],
            },
            Date.UTC(2026, 9, 10)
        );

        expect(first).toMatchObject({ date: "2026-10-08", rows: [{ account: "Chase", time: "22:30" }] });
    });

    it("keeps one day together when its entries were saved in different zones", () => {
        const { log } = ledgerOverview(
            {
                ...NO_BOOKS,
                appMeta: zone("America/Caracas"),
                transactions: [
                    entry("lunch", { date: Date.UTC(2026, 9, 8, 16), day: Date.UTC(2026, 9, 8, 4) }),
                    entry("saved in Paris", { date: Date.UTC(2026, 9, 8, 23), day: Date.UTC(2026, 9, 8, 22) }),
                ],
            },
            Date.UTC(2026, 9, 10)
        );

        expect(log.map((day) => [day.date, day.rows.length])).toStrictEqual([["2026-10-08", 2]]);
    });

    it("reads an entry's time at its own offset on the day the clocks go back", () => {
        const {
            log: [first],
        } = ledgerOverview(
            {
                ...NO_BOOKS,
                appMeta: zone("America/New_York"),
                transactions: [entry("lunch", { date: Date.UTC(2026, 10, 1, 17), day: Date.UTC(2026, 10, 1, 4) })],
            },
            Date.UTC(2026, 10, 2)
        );

        expect(first).toMatchObject({ date: "2026-11-01", rows: [{ time: "12:00" }] });
    });

    it("reads today at the offset it dates entries with when no zone is stored", () => {
        const { summary } = ledgerOverview(
            { ...NO_BOOKS, transactions: [entry("taxi", { day: Date.UTC(2026, 9, 8, 4) })] },
            Date.UTC(2026, 9, 10, 2, 30)
        );

        expect(summary.today).toBe("2026-10-09");
    });

    it("puts an entry's daily bar on the day the log shows it", () => {
        const {
            log: [first],
            summary,
        } = ledgerOverview(
            {
                ...NO_BOOKS,
                appMeta: zone("America/Caracas"),
                transactions: [
                    entry("late taxi", { date: Date.UTC(2026, 9, 8, 23, 30), day: Date.UTC(2026, 9, 8, 22) }),
                ],
            },
            Date.UTC(2026, 9, 20, 12)
        );

        expect(summary.spentByDay.map((bar) => bar.date)).toStrictEqual([first?.date]);
    });

    it("counts the first hour of a month the clocks go back in", () => {
        const { summary } = ledgerOverview(
            {
                ...NO_BOOKS,
                appMeta: zone("America/New_York"),
                transactions: [
                    entry("last night", {
                        amount: 100,
                        date: Date.UTC(2026, 10, 1, 3, 30),
                        day: Date.UTC(2026, 9, 31, 4),
                    }),
                    entry("after midnight", {
                        amount: 7,
                        date: Date.UTC(2026, 10, 1, 4, 30),
                        day: Date.UTC(2026, 10, 1, 4),
                    }),
                ],
            },
            Date.UTC(2026, 10, 9, 17)
        );

        expect(summary).toMatchObject({
            from: "2026-11-01",
            spent: 7,
            spentByDay: [{ amount: 7, date: "2026-11-01" }],
            to: "2026-11-30",
        });
    });

    it("cuts the month at the latest entry's offset when no zone is stored", () => {
        const { summary } = ledgerOverview(
            {
                ...NO_BOOKS,
                transactions: [
                    entry("last month", {
                        amount: 100,
                        date: Date.UTC(2026, 9, 31, 20),
                        day: Date.UTC(2026, 9, 31, 4),
                    }),
                    entry("this month", {
                        amount: 7,
                        date: Date.UTC(2026, 10, 9, 15),
                        day: Date.UTC(2026, 10, 9, 5),
                    }),
                ],
            },
            Date.UTC(2026, 10, 9, 17)
        );

        expect(summary).toMatchObject({ from: "2026-11-01", spent: 7, to: "2026-11-30", today: "2026-11-09" });
    });

    it("turns over at the owner's midnight unless an entry lands first", () => {
        const now = Date.UTC(2026, 9, 9, 15);
        const books = { ...NO_BOOKS, appMeta: zone("America/Caracas") };

        expect(ledgerOverview(books, now).nextChangeAt).toBe(Date.UTC(2026, 9, 10, 4));
        expect(
            ledgerOverview(
                {
                    ...books,
                    transactions: [
                        entry("late dinner", { date: Date.UTC(2026, 9, 10, 1), day: Date.UTC(2026, 9, 9, 4) }),
                    ],
                },
                now
            ).nextChangeAt
        ).toBe(Date.UTC(2026, 9, 10, 1));
    });

    it("turns over when a balance adjustment comes due", () => {
        const now = Date.UTC(2026, 9, 9, 15);
        const due = now + 60_000;

        expect(
            ledgerOverview(
                {
                    ...NO_BOOKS,
                    appMeta: zone("America/Caracas"),
                    outsideMoves: [{ accountId: "chase", amount: 5, amountUsd: 5, date: due, deletedAt: null, seq: 1 }],
                },
                now
            ).nextChangeAt
        ).toBe(due);
    });

    it("counts each part of an entry split across categories under its own category", () => {
        const now = Date.UTC(2026, 9, 10);
        const budget = (categoryId: string): LedgerRows["budgets"][number] => ({
            amount: 100,
            amountUsd: 100,
            categoryId,
            currency: "USD",
            dateCreated: 0,
            deletedAt: null,
            localId: `budget-${categoryId}`,
            name: null,
            rollover: false,
            seq: 1,
            startDate: Date.UTC(2026, 9, 1),
            type: BUDGET_TYPE.month,
        });
        const { budgets, summary } = ledgerOverview(
            {
                ...NO_BOOKS,
                budgets: [budget("food"), budget("home")],
                categories: [category("food"), category("home")],
                transactionSplits: [part("food", 70), part("home", 30), part("home", 50, now)],
                transactions: [entry("groceries run", { amount: 100, amountUsd: 100, categoryId: "food" })],
            },
            now
        );

        expect(summary.spentByCategory).toStrictEqual([
            { amount: 70, category: "food" },
            { amount: 30, category: "home" },
        ]);
        expect(budgets.categories.map(({ categoryId, spent }) => [categoryId, spent])).toStrictEqual([
            ["food", 70],
            ["home", 30],
        ]);
        expect(summary.spent).toBe(100);
        expect(summary.spentByDay).toStrictEqual([{ amount: 100, date: "2026-10-09" }]);
    });

    it("files a part left under a deleted category as Uncategorized and leaves spent whole", () => {
        const now = Date.UTC(2026, 9, 10);
        const { summary } = ledgerOverview(
            {
                ...NO_BOOKS,
                categories: [category("food"), { ...category("gone"), deletedAt: 0 }],
                transactionSplits: [part("food", 70), part("gone", 30)],
                transactions: [entry("groceries run", { amount: 100, amountUsd: 100, categoryId: "food" })],
            },
            now
        );

        expect(summary.spentByCategory).toStrictEqual([
            { amount: 70, category: "food" },
            { amount: 30, category: "Uncategorized" },
        ]);
        expect(summary.spent).toBe(100);
    });
});

function inZone<T>(runtime: string, run: () => T): T {
    const before = process.env.TZ;
    process.env.TZ = runtime;
    try {
        return run();
    } finally {
        if (before === undefined) {
            delete process.env.TZ;
        } else {
            process.env.TZ = before;
        }
    }
}

describe("upcoming charges", () => {
    const RUNTIMES = ["UTC", "Europe/Berlin", "America/Santiago", "Pacific/Kiritimati", "Pacific/Pago_Pago"];
    // The server renders in its own zone and the browser hydrates in the reader's; both must read the ledger's days.
    const upcomingIn = (runtime: string, transactions: Entry[], now: number) =>
        inZone(runtime, () => ledgerOverview({ ...NO_BOOKS, appMeta: zone("UTC"), transactions }, now).upcoming);
    const monthly = (note: string, date: number, row: Partial<Entry> = {}) =>
        entry(note, { date, day: date, recurringType: RECURRING_TYPE.monthly, ...row });

    it.each(RUNTIMES)("lands a monthly charge on the ledger's day when the runtime is in %s", (runtime) => {
        const { charges } = upcomingIn(
            runtime,
            [monthly("rent", Date.UTC(2026, 10, 18, 15, 37))],
            Date.UTC(2026, 11, 14, 19, 44)
        );

        expect(charges.map((charge) => charge.nextCharge)).toStrictEqual(["2026-12-18"]);
    });

    it.each(RUNTIMES)("ignores a time the runtime's clocks skip, in %s", (runtime) => {
        // 02:45 on 29 March doesn't exist in Berlin; read locally it would still be in the future at 03:15.
        const { charges } = upcomingIn(
            runtime,
            [monthly("gym", Date.UTC(2026, 2, 29, 2, 45))],
            Date.UTC(2026, 2, 29, 3, 15)
        );

        expect(charges.map((charge) => charge.nextCharge)).toStrictEqual(["2026-04-29"]);
    });

    it.each(RUNTIMES)("counts a schedule that ends today in the monthly cost, in %s", (runtime) => {
        const { monthlyCost } = upcomingIn(
            runtime,
            [monthly("phone", Date.UTC(2026, 10, 14, 12), { recurringEndDate: Date.UTC(2026, 11, 14) })],
            Date.UTC(2026, 11, 14, 18)
        );

        expect(monthlyCost.map((cost) => cost.schedules)).toStrictEqual([1]);
    });
});
