import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { ledgerGlance } from "@outlayr/money/ledger-view";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import { accountRow, docOf, ledgerBooks, outsideMoveRow, transactionRow } from "../../../lib/test-ledger";
import { accountRows } from "../accounts/model";
import type { AccountRow } from "../accounts/model";
import {
    debtAsks,
    debtSchedule,
    debtsModel,
    dueBucket,
    dueGroups,
    dueRows,
    nextPayment,
    payWindow,
    payoffEndedOn,
    planLine,
    rowSections,
    standingOf,
} from "./model";
import type { DebtRow } from "./model";
import { outsideMove } from "./writes";
import type { DebtVerb } from "./writes";

const NOW = Date.parse("2026-11-08T15:00:00Z");

const envelope = (localId: string) => ({
    deletedAt: null,
    deviceId: "device",
    localId,
    seq: 1,
    updatedAt: 0,
    userId: "owner",
});

const move = (localId: string, verb: DebtVerb, amount: number, date: string) => {
    const result = outsideMove(
        { exchangeRates: [] },
        {
            amount,
            date: Date.parse(date),
            note: localId,
            person: { currency: "USD", id: "elena" },
            usd: null,
            verb,
        },
        localId,
        0
    );
    if (result.table !== "outsideMoves") {
        throw new Error("expected an outside move");
    }
    return outsideMoveRow({ ...envelope(localId), ...result.fields });
};

function elena(
    moves: ReturnType<typeof move>[],
    goals: readonly Doc<"savingsGoals">[] = [],
    transactions: readonly Doc<"transactions">[] = []
) {
    const books = ledgerBooks({
        accounts: [
            accountRow({
                ...envelope("elena"),
                initialBalanceDate: Date.parse("2026-06-01T12:00:00Z"),
                initialBalanceUsd: 0,
                kind: "person",
                name: "Elena",
            }),
        ],
        appMeta: [{ key: "timeZone", value: "UTC" }],
        outsideMoves: moves,
        savingsGoals: goals,
        transactions,
    });
    const ledger = prepareLedger(books, NOW);
    return { ledger, model: debtsModel(ledger, accountRows(ledger, ledgerGlance(books, NOW))) };
}

describe("debts model", () => {
    it("reads a loan paid back in part as owed, with each movement's label and the balance it left", () => {
        const { model } = elena([
            move("car", "borrowed", 1900, "2026-06-30T12:00:00Z"),
            move("july", "paidBack", 200, "2026-07-31T12:00:00Z"),
            move("august", "paidBack", 200, "2026-08-31T12:00:00Z"),
        ]);
        const [row] = model.youOwe;
        expect(row?.amount).toBe(1500);
        expect(row?.facts.movements.map(({ amount, balance, kind }) => ({ amount, balance, kind }))).toStrictEqual([
            { amount: -200, balance: 1500, kind: "paidBack" },
            { amount: -200, balance: 1700, kind: "paidBack" },
            { amount: 1900, balance: 1900, kind: "borrowed" },
        ]);
        expect(row?.facts).toMatchObject({
            added: { count: 1, total: 1900 },
            repaid: { count: 2, total: 400 },
            side: "youOwe",
            since: "2026-06-30",
        });
    });

    it("keeps the side of each balance when a movement crosses zero", () => {
        const date = Date.parse("2026-10-24T12:00:00Z");
        const purchase = transactionRow({ accountId: "elena", amount: 150, date, day: date, localId: "purchase" });
        const { model } = elena([move("loan", "lent", 100, "2026-10-12T12:00:00Z")], [], [purchase]);
        expect(model.youOwe[0]?.facts.movements).toMatchObject([
            { balance: 50, kind: "boughtOnCredit", signal: -150, standing: "youOwe" },
            { balance: 100, signal: 100, standing: "owesYou" },
        ]);
    });

    it("labels money back from someone who owed you as got paid back, and dates a settled debt by its last payment", () => {
        const { model } = elena([
            move("deposit", "lent", 200, "2026-10-12T12:00:00Z"),
            move("half", "gotPaidBack", 80, "2026-10-24T12:00:00Z"),
            move("rest", "gotPaidBack", 120, "2026-10-31T12:00:00Z"),
        ]);
        const [row] = model.settled;
        expect(row?.facts.movements.map((each) => each.kind)).toStrictEqual(["gotPaidBack", "gotPaidBack", "lent"]);
        expect(row?.facts).toMatchObject({ added: { total: 200 }, repaid: { total: 200 }, since: "2026-10-31" });
    });
});

describe("standing", () => {
    it("reads a float residue as settled", () => {
        expect(standingOf(0.1 + 0.2 - 0.3, "USD")).toBe("settled");
    });
});

describe("due dates", () => {
    const today = "2026-12-03";

    it("buckets a day into late, this week, later this month and later months", () => {
        expect(dueBucket("2026-11-30", today)).toBe("late");
        expect(dueBucket("2026-12-03", today)).toBe("thisWeek");
        expect(dueBucket("2026-12-09", today)).toBe("thisWeek");
        expect(dueBucket("2026-12-11", today)).toBe("laterThisMonth");
        expect(dueBucket("2027-01-02", today)).toBe("later");
        expect(dueBucket(null, today)).toBe("none");
    });

    const ledger = prepareLedger(ledgerBooks({ appMeta: [{ key: "timeZone", value: "UTC" }] }), NOW);

    const row = (
        name: string,
        amount: number,
        standing: "owesYou" | "youOwe",
        line: { behind?: number | null; perMonth: number; start: string; target: string } | null,
        currency = "USD"
    ): DebtRow => ({
        account: {
            balance: amount,
            checkedAt: null,
            creditLimit: null,
            currency,
            exact: true,
            id: name,
            initialBalance: 0,
            kind: "person",
            look: { color: null, emoji: null, icon: null, imageKey: null, name, person: true },
            name,
            openedDay: "",
            paymentDay: null,
            statementDay: null,
            value: amount,
        },
        amount,
        card: false,
        facts: {
            added: { count: 0, total: 0 },
            movements: [],
            repaid: { count: 0, total: 0 },
            side: null,
            since: null,
        },
        lastDay: "",
        line: line
            ? {
                  behind: line.behind ?? null,
                  endedOn: null,
                  fraction: 0.5,
                  goal: docOf<"savingsGoals">({
                      ...envelope("goal"),
                      accountId: name,
                      currency,
                      dateCreated: 0,
                      name: "Debt plan",
                      sortOrder: 0,
                      startAmount: -amount,
                      targetAmount: 0,
                      targetAmountUsd: 0,
                      targetDate: null,
                  }),
                  pace: { monthsLeft: 5, perMonth: line.perMonth },
                  reached: false,
                  startDay: line.start,
                  targetDay: line.target,
              }
            : null,
        standing,
        value: amount,
    });

    it("reads the next ask as the plan plus what is behind", () => {
        const [late] = dueRows(
            ledger,
            [row("Elena", 500, "youOwe", { behind: 20, perMonth: 100, start: "2026-06-30", target: "2027-02-28" })],
            today
        );
        expect(late).toMatchObject({ behind: 20, day: "2027-02-28", late: false, left: 500, next: 120 });
    });

    it("never asks for more than is left", () => {
        const [small] = dueRows(
            ledger,
            [row("Sam", 50, "youOwe", { perMonth: 100, start: "2026-09-01", target: "2027-06-30" })],
            today
        );
        expect(small?.next).toBe(50);
        const [soon] = dueRows(
            ledger,
            [row("Ana", 500, "youOwe", { behind: 20, perMonth: 100, start: "2026-09-01", target: "2026-12-20" })],
            today
        );
        expect(soon?.next).toBe(500);
    });

    it("keeps this window's scheduled asks in You pay, and only owed-to-you rows in You get", () => {
        const rows = dueRows(
            ledger,
            [
                row("Elena", 500, "youOwe", { behind: 20, perMonth: 100, start: "2026-11-01", target: "2027-03-31" }),
                row("Ana", 120, "owesYou", { perMonth: 120, start: "2026-11-01", target: "2026-12-30" }),
                row("Later", 200, "youOwe", { perMonth: 50, start: "2026-12-01", target: "2027-06-30" }),
                row("No plan", 90, "youOwe", null),
            ],
            today
        );
        const window = payWindow(ledger, rows, today, 30);
        expect(window.pay).toEqual({ count: 2, exact: true, late: 0, total: 170 });
        expect(window.get).toEqual({
            count: 1,
            exact: true,
            late: 0,
            next: { day: "2026-12-30", name: "Ana" },
            total: 120,
        });
    });

    it("reads the window from the schedule, not from the payoff target", () => {
        const day = "2026-01-05";
        const rows = dueRows(
            ledger,
            [row("Elena", 1500, "youOwe", { perMonth: 300, start: "2025-12-01", target: "2026-06-10" })],
            day
        );
        expect(payWindow(ledger, rows, day, 30).pay).toEqual({ count: 1, exact: true, late: 0, total: 300 });
        expect(nextPayment(rows, day)).toEqual({ day: "2026-01-10", name: "Elena" });
    });

    it("marks the window unknown when one of its amounts has no rate", () => {
        const rows = dueRows(
            ledger,
            [row("Elena", 500, "youOwe", { perMonth: 100, start: "2026-11-01", target: "2027-03-31" }, "EUR")],
            today
        );
        expect(payWindow(ledger, rows, today, 30).pay.exact).toBe(false);
    });

    it("counts a catch-up once, even when its target is still ahead", () => {
        const rows = dueRows(
            ledger,
            [row("Elena", 500, "youOwe", { behind: 30, perMonth: 100, start: "2026-11-01", target: "2026-12-20" })],
            today
        );
        expect(payWindow(ledger, rows, today).pay).toEqual({ count: 1, exact: true, late: 0, total: 500 });
    });

    it("counts a behind debt whose target sits past the window as late money, in the total and the count", () => {
        const rows = dueRows(
            ledger,
            [row("Elena", 500, "youOwe", { behind: 30, perMonth: 100, start: "2026-11-01", target: "2027-02-01" })],
            today
        );
        expect(payWindow(ledger, rows, today).pay).toEqual({ count: 2, exact: true, late: 130, total: 230 });
    });

    it("puts each day in one group, so a week row never repeats under its month", () => {
        const groups = dueGroups(
            dueRows(
                ledger,
                [
                    row("Ana", 100, "owesYou", { perMonth: 100, start: "2026-12-01", target: "2027-01-02" }),
                    row("Luis", 100, "owesYou", { perMonth: 100, start: "2026-12-01", target: "2027-01-15" }),
                ],
                "2026-12-29"
            ),
            "2026-12-29"
        );
        expect(
            groups.map((group) => [group.bucket, group.key, group.rows.map((item) => item.account.account.name)])
        ).toStrictEqual([
            ["thisWeek", "week", ["Ana"]],
            ["later", "2027-01", ["Luis"]],
        ]);
        expect(groups.flatMap((group) => group.rows.map((item) => item.account.account.id))).toStrictEqual([
            "Ana",
            "Luis",
        ]);
    });

    it("exposes the window asks with a stable account id, late first and chronological, and totals read off them", () => {
        const rows = dueRows(
            ledger,
            [
                row("Later", 200, "youOwe", { perMonth: 50, start: "2026-12-01", target: "2027-06-30" }),
                row("Late", 120, "owesYou", { perMonth: 120, start: "2026-11-01", target: "2026-12-02" }),
                row("Ana", 120, "owesYou", { perMonth: 60, start: "2026-11-01", target: "2026-12-20" }),
            ],
            today
        );
        const asks = debtAsks(ledger, rows, today);
        expect(asks.map((ask) => [ask.accountId, ask.owesYou, ask.late, ask.source, ask.value])).toStrictEqual([
            ["Late", true, true, "plan", 120],
            ["Ana", true, false, "plan", 120],
            ["Later", false, false, "plan", 50],
        ]);
        const window = payWindow(ledger, rows, today);
        expect(window.get.total).toBe(asks.filter((ask) => ask.owesYou).reduce((total, ask) => total + ask.value, 0));
        expect(window.pay.total).toBe(asks.filter((ask) => !ask.owesYou).reduce((total, ask) => total + ask.value, 0));
        expect(window.get.late).toBe(
            asks.filter((ask) => ask.owesYou && ask.late).reduce((total, ask) => total + ask.value, 0)
        );
    });

    it("orders the dock by who owes exactly as the table groups it", () => {
        const rows = dueRows(
            ledger,
            [
                row("Ana", 100, "owesYou", { perMonth: 100, start: "2026-12-01", target: "2026-12-20" }),
                row("Luis", 100, "youOwe", { perMonth: 100, start: "2026-12-01", target: "2026-12-10" }),
                row("Zara", 100, "owesYou", { perMonth: 100, start: "2026-12-01", target: "2026-12-05" }),
            ],
            today
        );
        const order = (sort: "due" | "who") =>
            rowSections(rows, sort, false, today).flatMap((section) =>
                section.rows.map((item) => item.account.account.name)
            );
        expect(order("due")).toStrictEqual(["Zara", "Luis", "Ana"]);
        expect(order("who")).toStrictEqual(["Zara", "Ana", "Luis"]);
    });
});

describe("debt schedule", () => {
    const today = "2026-12-03";
    const ledger = prepareLedger(
        ledgerBooks({ appMeta: [{ key: "timeZone", value: "UTC" }] }),
        Date.parse("2026-12-03T15:00:00Z")
    );
    const row = (
        amount: number,
        line: { behind: number; perMonth: number; start: string; startAmount?: number | null; target: string }
    ): DebtRow => ({
        account: {
            balance: amount,
            checkedAt: null,
            creditLimit: null,
            currency: "USD",
            exact: true,
            id: "elena",
            initialBalance: 0,
            kind: "person",
            look: { color: null, emoji: null, icon: null, imageKey: null, name: "Elena", person: true },
            name: "Elena",
            openedDay: "",
            paymentDay: null,
            statementDay: null,
            value: amount,
        },
        amount,
        card: false,
        facts: {
            added: { count: 0, total: 0 },
            movements: [],
            repaid: { count: 0, total: 0 },
            side: null,
            since: null,
        },
        lastDay: "",
        line: {
            behind: line.behind,
            endedOn: null,
            fraction: 0.4,
            goal: docOf<"savingsGoals">({
                ...envelope("goal"),
                accountId: "elena",
                currency: "USD",
                dateCreated: 0,
                name: "Debt plan",
                sortOrder: 0,
                startAmount: line.startAmount === null ? undefined : -(line.startAmount ?? amount),
                targetAmount: 0,
                targetAmountUsd: 0,
                targetDate: null,
            }),
            pace: { monthsLeft: 3, perMonth: line.perMonth },
            reached: false,
            startDay: line.start,
            targetDay: line.target,
        },
        standing: "youOwe",
        value: amount,
    });
    const scheduleOf = (amount: number, line: Parameters<typeof row>[1], day = today) => {
        const [due] = dueRows(ledger, [row(amount, line)], day);
        if (!due) {
            throw new Error("no due row");
        }
        const schedule = debtSchedule(due, day);
        if (!schedule) {
            throw new Error("no schedule");
        }
        return schedule;
    };
    const monthsOf = (schedule: ReturnType<typeof scheduleOf>) =>
        schedule.rows.map((payment) => payment.day?.slice(0, 7) ?? null);

    it("lays Elena's paid-ahead plan over consecutive months and reads progress in money", () => {
        const schedule = scheduleOf(
            1500,
            { behind: 0, perMonth: 300, start: "2026-12-04", startAmount: 2000, target: "2027-04-30" },
            "2026-12-04"
        );
        expect(schedule.rows).toStrictEqual([
            { amount: 300, balance: 1200, catchUp: false, day: "2026-12-30" },
            { amount: 300, balance: 900, catchUp: false, day: "2027-01-30" },
            { amount: 300, balance: 600, catchUp: false, day: "2027-02-28" },
            { amount: 300, balance: 300, catchUp: false, day: "2027-03-30" },
            { amount: 300, balance: 0, catchUp: false, day: "2027-04-30" },
        ]);
        expect(schedule.rows.reduce((total, payment) => total + payment.amount, 0)).toBe(1500);
        expect(schedule.progress).toStrictEqual({ paid: 500, start: 2000 });
    });

    it("asks an expired plan's whole remainder as one late payment", () => {
        const day = "2026-12-04";
        const [due] = dueRows(
            ledger,
            [row(600, { behind: 0, perMonth: 100, start: "2026-10-15", target: "2026-11-15" })],
            day
        );
        if (!due) {
            throw new Error("no due row");
        }
        expect(debtSchedule(due, day)?.rows).toStrictEqual([{ amount: 600, balance: 0, catchUp: false, day: null }]);
        expect(payWindow(ledger, [due], day).pay).toMatchObject({ late: 600, total: 600 });
    });

    it("splits a late catch-up from the target month's due day", () => {
        const schedule = scheduleOf(
            500,
            { behind: 30, perMonth: 100, start: "2026-11-15", target: "2027-01-15" },
            "2026-12-20"
        );
        expect(schedule.rows).toStrictEqual([
            { amount: 130, balance: 370, catchUp: true, day: null },
            { amount: 370, balance: 0, catchUp: false, day: "2027-01-15" },
        ]);
        expect(schedule.rows.reduce((total, payment) => total + payment.amount, 0)).toBe(500);
    });

    it("folds the pace's rounding remainder into the last payment", () => {
        const schedule = scheduleOf(
            700,
            { behind: 0, perMonth: 700 / 12, start: "2026-06-04", startAmount: 1200, target: "2027-12-31" },
            "2026-12-04"
        );
        expect(schedule.rows).toHaveLength(12);
        expect(schedule.rows.at(-1)).toStrictEqual({ amount: 58.37, balance: 0, catchUp: false, day: "2027-11-30" });
    });

    it("never folds a whole payment into the last one as rounding residue", () => {
        const schedule = scheduleOf(0.03, {
            behind: 0,
            perMonth: 0.01,
            start: "2026-12-03",
            startAmount: 0.03,
            target: "2027-12-03",
        });
        expect(schedule.rows.map((payment) => payment.amount)).toStrictEqual([0.01, 0.01, 0.01]);
    });

    it("keeps a late catch-up undated even when it clears the balance in the target month", () => {
        const schedule = scheduleOf(
            500,
            { behind: 500, perMonth: 250, start: "2026-11-15", target: "2027-01-15" },
            "2026-12-20"
        );
        expect(schedule.rows).toStrictEqual([{ amount: 500, balance: 0, catchUp: true, day: null }]);
    });

    it("keeps a plan that clears early on its own month's due day", () => {
        const schedule = scheduleOf(150, {
            behind: 0,
            perMonth: 100,
            start: "2026-12-04",
            startAmount: 150,
            target: "2027-06-04",
        });
        expect(schedule.rows).toStrictEqual([
            { amount: 100, balance: 50, catchUp: false, day: "2026-12-04" },
            { amount: 50, balance: 0, catchUp: false, day: "2027-01-04" },
        ]);
    });

    it("counts an ahead plan's rows once per month", () => {
        const schedule = scheduleOf(100, {
            behind: 0,
            perMonth: 50,
            start: "2026-04-15",
            startAmount: 1200,
            target: "2027-03-15",
        });
        expect(schedule.rows).toHaveLength(2);
        expect(monthsOf(schedule)).toStrictEqual(["2026-12", "2027-01"]);
    });

    it("leaves progress unknown when the plan's starting amount is missing", () => {
        const schedule = scheduleOf(600, {
            behind: 0,
            perMonth: 300,
            start: "2026-10-04",
            startAmount: null,
            target: "2027-03-04",
        });
        expect(schedule.progress).toBeNull();
    });

    it("shows the schedule's first amount as the list's next ask", () => {
        const [item] = dueRows(
            ledger,
            [row(10.22, { behind: 0, perMonth: 10.21, start: "2026-12-03", target: "2027-06-03" })],
            today
        );
        if (!item) {
            throw new Error("no due row");
        }
        expect(item.next).toBe(10.22);
        expect(debtSchedule(item, today)?.rows[0]?.amount).toBe(10.22);
    });

    it("folds what the pace cannot clear before the target into the last row", () => {
        const schedule = scheduleOf(
            30_000,
            { behind: 0, perMonth: 10, start: "2026-01-01", target: "2051-01-10" },
            "2026-01-05"
        );
        expect(schedule.rows.reduce((total, payment) => total + payment.amount, 0)).toBe(30_000);
        expect(schedule.rows.at(-1)).toMatchObject({ balance: 0 });
    });

    it("closes a plan past the row cap on its real target day", () => {
        const schedule = scheduleOf(
            121_200,
            { behind: 0, perMonth: 100, start: "2026-01-05", target: "2127-01-10" },
            "2026-01-05"
        );
        expect(schedule.rows.length).toBe(1201);
        expect(schedule.rows.at(-1)).toStrictEqual({
            amount: 1200,
            balance: 0,
            catchUp: false,
            day: "2127-01-10",
        });
        expect(schedule.rows.at(-2)?.balance).toBe(1200);
        expect(schedule.rows.reduce((total, payment) => total + payment.amount, 0)).toBe(121_200);
    });
});

describe("plan pace", () => {
    const now = Date.parse("2026-11-15T15:00:00Z");
    const books = ledgerBooks({
        appMeta: [{ key: "timeZone", value: "UTC" }],
        savingsGoals: [
            docOf<"savingsGoals">({
                ...envelope("plan"),
                accountId: "elena",
                currency: "USD",
                dateCreated: Date.parse("2026-06-15T12:00:00Z"),
                name: "Plan",
                sortOrder: 0,
                startAmount: -600,
                startAmountUsd: -600,
                targetAmount: 0,
                targetAmountUsd: 0,
                targetDate: Date.parse("2027-08-16T12:00:00Z"),
            }),
        ],
    });

    it.each(["2026-12-20", "2026-12-24", "2026-12-31"])(
        "does not call a single payment due %s behind on Dec 20",
        (target) => {
            const at = Date.parse("2026-12-20T12:00:00Z");
            const created = Date.parse("2026-12-10T12:00:00Z");
            const [plan] = books.savingsGoals;
            if (!plan) {
                throw new Error("missing plan");
            }
            const current = ledgerBooks({
                ...books,
                accounts: [
                    accountRow({
                        localId: "elena",
                        kind: "person",
                        name: "Elena",
                        initialBalance: -600,
                        initialBalanceDate: created,
                    }),
                ],
                savingsGoals: [{ ...plan, dateCreated: created, targetDate: Date.parse(`${target}T12:00:00Z`) }],
            });
            const ledger = prepareLedger(current, at);
            const model = debtsModel(ledger, accountRows(ledger, ledgerGlance(current, at)));
            const [due] = dueRows(ledger, model.youOwe, ledger.today);
            if (!due) {
                throw new Error("missing debt");
            }
            expect(due.account.line?.behind).toBeNull();
            expect(debtSchedule(due, ledger.today)?.rows).toStrictEqual([
                { amount: 600, balance: 0, catchUp: false, day: target },
            ]);
        }
    );

    it("counts only the unpaid portion of a past installment between due dates", () => {
        const ledger = prepareLedger(books, Date.parse("2026-07-10T12:00:00Z"));
        const row = { balance: -600, currency: "USD", id: "elena", name: "Elena" } as AccountRow;
        // The first of fourteen payments fell due June 16. July 16 is still ahead.
        expect(planLine(ledger, { ...row, balance: -570 }, [])?.behind).toBe(12.86);
        expect(planLine(ledger, { ...row, balance: -557.14 }, [])?.behind).toBeNull();
    });

    const paceIn = (tz: string) => {
        const before = process.env.TZ;
        process.env.TZ = tz;
        try {
            const ledger = prepareLedger(books, now);
            const row = { balance: -600, currency: "USD", id: "elena", name: "Elena" } as AccountRow;
            const line = planLine(ledger, row, []);
            return { behind: line?.behind, monthsLeft: line?.pace?.monthsLeft };
        } finally {
            if (before === undefined) {
                delete process.env.TZ;
            } else {
                process.env.TZ = before;
            }
        }
    };

    it("counts the same months and the same shortfall whatever zone the process runs in", () => {
        const utc = paceIn("UTC");
        expect(utc.monthsLeft).toBe(9);
        expect(utc.behind).toBeGreaterThan(0);
        expect(paceIn("America/New_York")).toEqual(utc);
        expect(paceIn("Atlantic/Azores")).toEqual(utc);
    });
});

describe("payoff end day", () => {
    const owed = [{ amount: 500, day: "2026-09-01" }];

    it("ends on the day the balance came back to zero", () => {
        const paid = [...owed, { amount: -200, day: "2026-09-15" }, { amount: -300, day: "2026-10-01" }];
        expect(payoffEndedOn(-500, "2026-09-01", paid, "USD")).toBe("2026-10-01");
    });

    it("still ends when the last payment and a new loan land the same day", () => {
        const again = [...owed, { amount: -500, day: "2026-10-01" }, { amount: 300, day: "2026-10-01" }];
        expect(payoffEndedOn(-500, "2026-09-01", again, "USD")).toBe("2026-10-01");
    });

    it("ignores the zero it starts on when the direction is inferred", () => {
        expect(payoffEndedOn(0, "2026-09-01", [{ amount: 600, day: "2026-09-02" }], "USD")).toBeNull();
    });

    it("ends an unknown-start plan that opens on a loan from before its start", () => {
        const paid = [
            { amount: 600, day: "2026-09-01" },
            { amount: -600, day: "2026-10-01" },
        ];
        expect(payoffEndedOn(0, "2026-09-02", paid, "USD")).toBe("2026-10-01");
    });

    it("keeps an unknown-start plan open after a partial repayment", () => {
        const partial = [
            { amount: 600, day: "2026-09-01" },
            { amount: -100, day: "2026-09-15" },
        ];
        expect(payoffEndedOn(0, "2026-09-01", partial, "USD")).toBeNull();
    });

    it("stays open while anything is owed", () => {
        expect(payoffEndedOn(-500, "2026-09-01", [...owed, { amount: -499, day: "2026-10-01" }], "USD")).toBeNull();
    });
});

describe("a plan with no starting amount", () => {
    const plan = docOf<"savingsGoals">({
        ...envelope("plan"),
        accountId: "elena",
        currency: "USD",
        dateCreated: Date.parse("2026-09-01T12:00:00Z"),
        name: "Plan",
        sortOrder: 0,
        startAmountUsd: null,
        targetAmount: 0,
        targetAmountUsd: 0,
        targetDate: Date.parse("2027-01-08T12:00:00Z"),
    });

    it("reads no shortfall and asks the plan's pace as its first payment", () => {
        const { ledger, model } = elena([move("loan", "borrowed", 600, "2026-09-01T12:00:00Z")], [plan]);
        const [row] = model.youOwe;
        if (!row) {
            throw new Error("no debt row");
        }
        expect(row.line?.behind).toBeNull();
        expect(row.line?.pace).toStrictEqual({ monthsLeft: 2, perMonth: 300 });
        const [due] = dueRows(ledger, [row], ledger.today);
        if (!due) {
            throw new Error("no due row");
        }
        expect(due).toMatchObject({ behind: 0, next: 300 });
        expect(debtSchedule(due, ledger.today)?.rows[0]).toMatchObject({ amount: 300, catchUp: false });
    });

    it("ends the plan on the day the debt reaches zero", () => {
        const moves = [
            move("loan", "borrowed", 600, "2026-09-01T12:00:00Z"),
            move("settled", "paidBack", 600, "2026-10-05T12:00:00Z"),
        ];
        const { model } = elena(moves, [plan]);
        expect(model.settled[0]?.line?.endedOn).toBe("2026-10-05");
    });
});
