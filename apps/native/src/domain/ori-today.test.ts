import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { expect, test } from "vite-plus/test";

import { paymentDay } from "./dates";
import { noticeAbout, oriNoticeHref } from "./ori-open";
import { oriToday, roundRaise } from "./ori-today";
import type { TodayInput, TodayCharge, TodayBudget } from "./ori-today";
import { projectRunway } from "./runway";

const day = (n: number) => new Date(2027, 0, n);
const now = day(12);
const currency = "USD";
const zone = DEVICE_ZONE;
const charge = (name: string, amount: number, date: Date): TodayCharge => ({
    account: null,
    amount,
    currency,
    date,
    feeId: null,
    first: true,
    name,
    bill: {
        canEnd: true,
        date,
        feeUpdatedAt: null,
        id: name,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.monthly,
        updatedAt: now,
    },
});
const rent = charge("Rent", 850, day(14));
const netflix = charge("Netflix", 15.99, day(13));
const budget: TodayBudget = {
    amount: 400,
    carry: 0,
    currency,
    id: "food",
    main: false,
    name: "Food",
    spent: 348,
    updatedAt: now,
    window: { start: day(1), end: day(32) },
};

function ledger(charges: TodayCharge[], income = 1000, dues: TodayInput["dues"] = []): TodayInput {
    const runway = projectRunway({
        accounts: [{ id: "cash", name: "Cash", balance: 640 }],
        currency,
        dues,
        goals: [],
        goalsOn: false,
        loans: [],
        now,
        overrides: {},
        rates: buildRateTable([]),
        transactions: [...charges, charge("Pay", income, day(15))].map((item) => ({
            accountId: "cash",
            amount: item.amount,
            category: null,
            currency,
            date: item.date,
            id: item.name,
            income: item.name === "Pay",
            note: item.name,
            recurringAnchorDay: null,
            recurringCoefficient: 1,
            recurringType: RECURRING_TYPE.none,
        })),
        transfers: [],
        zone,
    });
    return {
        budgets: [],
        charges,
        dismissals: [],
        dues,
        firstWeekday: 2,
        now,
        recap: null,
        runway,
        scheduled: true,
        zone,
    };
}

function matters(input: TodayInput) {
    const result = oriToday(input);
    if (result.kind !== "matters") {
        throw new Error(result.kind);
    }
    return result.matters;
}

test("shows the first shortfall, folds the small entries to the cent and only offers a move that fixes it", () => {
    const charges = [netflix, rent, ...Array.from({ length: 5 }, (_, i) => charge(String(i), 1.01, day(13)))];
    const [short] = matters(ledger(charges));
    if (short.kind !== "short") {
        throw new Error(short.kind);
    }
    expect(short.row.balance).toBe(-231.04);
    expect(short.move?.id).toBe("Rent");
    const { math } = short;
    expect(math.more?.count).toBe(3);
    expect(
        math.rows.reduce((total, row) => total + Math.round(row.amount * 100), 64_000) +
            Math.round((math.more?.amount ?? 0) * 100)
    ).toBe(-23_104);
    expect(matters(ledger(charges, 100))[0]).toMatchObject({ kind: "short", move: null });
    expect(matters(ledger([...charges, charge("Bills", 700, day(14))], 2000))[0]).toMatchObject({
        kind: "short",
        move: null,
    });
});

test("keeps the priority order, caps at three and does not also list the bill behind a shortfall", () => {
    const input = ledger([netflix, rent]);
    const tomorrow = { ...input, now: day(13) };
    expect(matters({ ...tomorrow, budgets: [budget] }).map((item) => item.kind)).toStrictEqual(["short", "budget"]);
    const due = {
        accountId: "visa",
        amount: 20,
        closedOn: day(5),
        currency,
        date: day(12),
        dueOn: day(12),
        id: "visa",
        name: "Visa",
        income: false,
        kind: "card",
        scheduledDueOn: day(12),
    } satisfies TodayInput["dues"][number];
    const full = { ...input, dues: [due], budgets: [budget, { ...budget, id: "other", spent: 450 }] };
    expect(matters(full).map((item) => item.kind)).toStrictEqual(["short", "due", "overBudget"]);
    const [first] = matters(full);
    expect(matters({ ...full, dismissals: [first.dismiss] }).map((item) => item.kind)).toStrictEqual([
        "due",
        "overBudget",
        "charge",
    ]);
    expect(matters({ ...full, dismissals: [first.dismiss], now: day(13) })[0].kind).toBe("short");
});

test("never calls the day good over a problem that was only put off", () => {
    const input = ledger([rent]);
    const [short] = matters(input);
    expect(oriToday({ ...input, dismissals: [short.dismiss] })).toMatchObject({ kind: "clear", calm: false });
    expect(oriToday(ledger([]))).toMatchObject({ kind: "clear", calm: true });
});

test("asks again over the limit, but leaves an on-pace budget alone", () => {
    const input = { ...ledger([]), budgets: [budget] };
    const [near] = matters(input);
    expect(near).toMatchObject({ kind: "budget", raise: 450 });
    const dismissed = { ...input, dismissals: [near.dismiss] };
    expect(oriToday(dismissed).kind).toBe("clear");
    expect(matters({ ...dismissed, budgets: [{ ...budget, spent: 401 }] })[0].kind).toBe("overBudget");
    expect(oriToday({ ...input, now: day(31) }).kind).toBe("clear");
    expect(matters({ ...input, budgets: [{ ...budget, carry: 5 }] })[0]).toMatchObject({ raise: null });
});

test("keeps the recap through day four of the chosen week, only with activity and room", () => {
    const recap = { entries: 1, spent: 15, priorEntries: 0, priorSpent: 0, topCategory: null };
    const input = { ...ledger([]), now: day(14), recap };
    expect(oriToday(input)).toMatchObject({ fact: recap });
    expect(oriToday({ ...input, firstWeekday: 1 })).toMatchObject({ fact: null });
    expect(oriToday({ ...input, recap: { ...recap, entries: 0 } })).toMatchObject({ fact: null });
    expect(oriToday({ ...ledger([netflix, rent]), recap })).toMatchObject({ fact: null });
});

test("rounds up in currency units and never below spending", () => {
    expect(roundRaise(400, 348, "USD")).toBe(450);
    expect(roundRaise(100, 100, "USD")).toBe(110);
    expect(roundRaise(0.05, 0.05, "USD")).toBe(0.06);
    expect(roundRaise(1, 1, "JPY")).toBe(2);
    expect(roundRaise(400, 450, "USD")).toBe(500);
});

test("a statement that causes the shortfall is not also a due or a movable transaction", () => {
    const due = {
        accountId: "visa",
        amount: 700,
        closedOn: day(5),
        currency,
        date: day(13),
        dueOn: day(13),
        id: "card:visa",
        name: "Visa",
        income: false,
        kind: "card",
        scheduledDueOn: day(13),
    } satisfies TodayInput["dues"][number];
    const items = matters(ledger([netflix], 1000, [due]));
    expect(items.map((item) => item.kind)).toStrictEqual(["short", "charge"]);
    expect(items[0]).toMatchObject({ move: null, row: { name: "Visa" } });
});

test("a charge dismissal sticks to the occurrence and does not hide next month's charge", () => {
    const larger = charge("Gym", 30, day(13));
    const input = ledger([netflix, larger]);
    const [first] = matters(input);
    expect(first).toMatchObject({ kind: "charge", charge: { name: "Gym" } });
    const dismissed = { ...input, dismissals: [first.dismiss] };
    expect(matters(dismissed)[0]).toMatchObject({ charge: { name: "Netflix" } });
    const again = charge("Gym", 30, new Date(2027, 1, 13));
    expect(matters({ ...dismissed, charges: [again], now: new Date(2027, 1, 12) })[0]).toMatchObject({
        charge: { name: "Gym" },
    });
});

test("the tapped bill takes one spot even if put off, behind other matters or also the shortfall", () => {
    const input = { ...ledger([netflix, rent]), budgets: [budget, { ...budget, id: "other", spent: 450 }] };
    const [short] = matters(input);
    const putOff = { ...input, dismissals: [short.dismiss] };
    expect(matters({ ...putOff, about: { kind: "short" } }).map((item) => item.kind)).toStrictEqual([
        "short",
        "overBudget",
        "charge",
    ]);
    const about = { kind: "charge", id: rent.bill.id } satisfies TodayInput["about"];
    const items = matters({ ...input, about });
    expect(items.map((item) => item.kind)).toStrictEqual(["charge", "overBudget", "charge"]);
    expect(items[0]).toMatchObject({ charge: rent });
    const dismissed = { ...input, dismissals: [items[0].dismiss] };
    expect(matters({ ...dismissed, about })[0]).toMatchObject({ charge: rent });
    expect(matters(dismissed)[0].kind).toBe("short");
});

test("a notice can show a later charge or a quiet budget, but cannot revive a settled charge", () => {
    const later = charge("Gym", 20, day(23));
    const input = { ...ledger([netflix, later]), budgets: [{ ...budget, spent: 10 }] };
    const about = { kind: "charge", id: "Gym" } satisfies TodayInput["about"];
    expect(matters({ ...input, about })[0]).toMatchObject({ charge: later });
    expect(paymentDay(later.date, now, "en").when).toContain("23");
    expect(paymentDay(day(15), now, "en").when).toBe("on Friday");
    expect(matters({ ...input, about, charges: [netflix, charge("Gym", 20, day(11))] })).toMatchObject([
        { charge: netflix },
    ]);
    expect(matters({ ...input, about: { kind: "budget", id: "food" } })[0]).toMatchObject({ budget: { spent: 10 } });
    expect(
        matters({
            ...input,
            budgets: [{ ...budget, main: true, id: "local-id", spent: 10 }],
            about: { kind: "budget", id: "overall" },
        })[0]
    ).toMatchObject({ budget: { main: true } });
});

test("an account notice shows its later due once and falls back when it has been paid", () => {
    const due = {
        accountId: "visa",
        amount: 700,
        closedOn: day(5),
        currency,
        date: day(14),
        dueOn: day(14),
        id: "card:visa",
        name: "Visa",
        income: false,
        kind: "card",
        scheduledDueOn: day(14),
    } satisfies TodayInput["dues"][number];
    const about = { kind: "account", id: "visa" } satisfies TodayInput["about"];
    expect(matters({ ...ledger([netflix], 1000, [due]), about })).toMatchObject([{ due }, { charge: netflix }]);
    expect(matters({ ...ledger([netflix]), about })).toMatchObject([{ charge: netflix }]);
});

test("a malformed or unrelated URL never overrides the normal opening", () => {
    const about = { kind: "charge", id: "txn:13" } satisfies TodayInput["about"];
    expect(noticeAbout(oriNoticeHref(about, "tap").params)).toStrictEqual(about);
    expect(noticeAbout({ from: "notice", about: "charge" })).toBeUndefined();
    expect(noticeAbout({ from: "notice", about: "charge", aboutId: " " })).toBeUndefined();
    expect(noticeAbout({ from: "notice", about: "other", aboutId: "1" })).toBeUndefined();
    expect(noticeAbout({ from: "notice", about: "short", aboutId: "1" })).toBeUndefined();
    expect(noticeAbout({ from: "add", about: "short" })).toBeUndefined();
});
