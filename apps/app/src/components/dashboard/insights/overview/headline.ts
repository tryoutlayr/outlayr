import { round } from "@/lib/dashboard-series-ledger";
import type { Ledger, Scope } from "@/lib/dashboard-series-ledger";

import type { Daybook } from "./days";

export interface HeadlineSingleAccount {
    accountId: string;
    amount: number;
    categoryId: string;
    entryCount: number;
    kind: "singleAccount";
    merchantCount: number;
}

export interface HeadlineDominant {
    amount: number;
    categoryId: string;
    date: string | null;
    kind: "dominant";
    percent: number;
    total: number;
}

export interface HeadlineBusyDay {
    amount: number;
    categoryId: string;
    count: number;
    day: string;
    kind: "busyDay";
    total: number;
}

export interface HeadlineTwoDays {
    amount: number;
    categoryA: string | null;
    categoryB: string | null;
    dateA: string;
    dateB: string;
    kind: "twoDays";
    percent: number;
    total: number;
}

export interface HeadlineWeekDay {
    amount: number;
    categoryId: string | null;
    day: string;
    kind: "weekDay";
    percent: number;
    total: number;
}

export interface HeadlineYear {
    kind: "year";
    leaderId: string | null;
    lowestAmount: number;
    lowestKey: string;
    total: number;
    year: string;
}

export interface HeadlineFallback {
    amount: number;
    entryCount: number;
    kind: "fallback";
}

export type HeadlineFact =
    | HeadlineSingleAccount
    | HeadlineDominant
    | HeadlineBusyDay
    | HeadlineTwoDays
    | HeadlineWeekDay
    | HeadlineYear
    | HeadlineFallback;

const byId = (a: string, b: string) => {
    if (a < b) {
        return -1;
    }
    return a > b ? 1 : 0;
};

const BUSY_DAY_MIN = 5;
const BUSY_DAY_FACTOR = 2;
const DOMINANT_SHARE = 0.5;
const TWO_DAY_SHARE = 0.4;
const WEEK_DAY_SHARE = 0.25;

function singleAccountOf(ledger: Ledger, book: Daybook, scope: Scope): HeadlineSingleAccount | null {
    if (scope.accounts.length !== 1 || book.categories.length !== 1 || book.spent <= 0) {
        return null;
    }
    const [accountId] = scope.accounts;
    const [category] = book.categories;
    if (accountId === undefined || category === undefined || !ledger.accounts.has(accountId)) {
        return null;
    }
    return {
        accountId,
        amount: book.spent,
        categoryId: category.id,
        entryCount: book.entryCount,
        kind: "singleAccount",
        merchantCount: book.merchantCount,
    };
}

function yearOf(book: Daybook): HeadlineYear | null {
    if (book.kind !== "year") {
        return null;
    }
    const active = book.months.filter((month) => !month.future && month.spent > 0);
    const [lowest] = active.toSorted((a, b) => a.spent - b.spent || byId(a.key, b.key));
    const [first] = active;
    if (lowest === undefined || first === undefined) {
        return null;
    }
    const firstLeader = first.topCategoryId;
    const leaderId =
        firstLeader !== null && active.every((month) => month.topCategoryId === firstLeader) ? firstLeader : null;
    return {
        kind: "year",
        leaderId,
        lowestAmount: lowest.spent,
        lowestKey: lowest.key,
        total: book.spent,
        year: book.period.key,
    };
}

function dominantOf(book: Daybook): HeadlineDominant | null {
    const { topCategory } = book;
    if (topCategory === null || book.spent <= 0 || topCategory.amount / book.spent < DOMINANT_SHARE) {
        return null;
    }
    let topDay: { amount: number; day: string } | null = null;
    if (book.kind !== "year") {
        for (const day of book.days) {
            if (day.future) {
                continue;
            }
            const amount = day.categories.find((each) => each.id === topCategory.id)?.amount ?? 0;
            if (amount > 0 && (topDay === null || amount > topDay.amount)) {
                topDay = { amount, day: day.day };
            }
        }
    }
    return {
        amount: topCategory.amount,
        categoryId: topCategory.id,
        date: topDay?.day ?? null,
        kind: "dominant",
        percent: topCategory.amount / book.spent,
        total: book.spent,
    };
}

function busyDayOf(book: Daybook): HeadlineBusyDay | null {
    if (book.kind === "year") {
        return null;
    }
    const active = book.days.filter((day) => !day.future && day.entryCount > 0);
    const [busiest] = active.toSorted((a, b) => b.entryCount - a.entryCount || byId(a.day, b.day));
    const average = active.length > 0 ? book.entryCount / active.length : 0;
    if (
        busiest === undefined ||
        busiest.entryCount < BUSY_DAY_MIN ||
        busiest.entryCount < average * BUSY_DAY_FACTOR ||
        busiest.topCategoryId === null
    ) {
        return null;
    }
    return {
        amount: busiest.topCategoryAmount,
        categoryId: busiest.topCategoryId,
        count: busiest.entryCount,
        day: busiest.day,
        kind: "busyDay",
        total: busiest.spent,
    };
}

function weekOf(book: Daybook): HeadlineWeekDay | null {
    if (book.kind !== "week" || book.spent <= 0) {
        return null;
    }
    const [leading] = book.days
        .filter((day) => !day.future && day.spent > 0)
        .toSorted((a, b) => b.spent - a.spent || byId(a.day, b.day));
    if (leading === undefined || leading.spent / book.spent < WEEK_DAY_SHARE) {
        return null;
    }
    return {
        amount: leading.spent,
        categoryId: leading.topCategoryId,
        day: leading.day,
        kind: "weekDay",
        percent: leading.spent / book.spent,
        total: book.spent,
    };
}

function twoDaysOf(ledger: Ledger, book: Daybook): HeadlineTwoDays | null {
    if (book.kind !== "month" || book.spent <= 0) {
        return null;
    }
    const [first, second] = book.days
        .filter((day) => !day.future && day.spent > 0)
        .toSorted((a, b) => b.spent - a.spent || byId(a.day, b.day));
    if (first === undefined || second === undefined) {
        return null;
    }
    const combined = round(ledger, first.spent + second.spent);
    if (combined / book.spent < TWO_DAY_SHARE) {
        return null;
    }
    return {
        amount: combined,
        categoryA: first.topCategoryId,
        categoryB: second.topCategoryId,
        dateA: first.day,
        dateB: second.day,
        kind: "twoDays",
        percent: combined / book.spent,
        total: book.spent,
    };
}

/** The day the headline is about, used for the summary row before a day is picked. */
export function defaultDayOf(book: Daybook, fact: HeadlineFact, today: string): string | null {
    if (book.kind === "year") {
        return null;
    }
    const active = book.days.filter((day) => !day.future);
    const isActive = (day: string | null): day is string => day !== null && active.some((each) => each.day === day);
    let day: string | null = null;
    switch (fact.kind) {
        case "busyDay":
        case "weekDay": {
            const { day: headlineDay } = fact;
            day = headlineDay;
            break;
        }
        case "dominant": {
            day = fact.date;
            break;
        }
        case "twoDays": {
            day = fact.dateA > fact.dateB ? fact.dateA : fact.dateB;
            break;
        }
        default: {
            break;
        }
    }
    if (isActive(day)) {
        return day;
    }
    if (isActive(today)) {
        return today;
    }
    return [...active].reverse().find((each) => each.entryCount > 0)?.day ?? active.at(-1)?.day ?? null;
}

/** Picks the clearest fact of the period, falling back to the total for an even stretch. */
export function headlineOf(ledger: Ledger, book: Daybook, scope: Scope): HeadlineFact {
    const fact =
        singleAccountOf(ledger, book, scope) ??
        yearOf(book) ??
        dominantOf(book) ??
        busyDayOf(book) ??
        weekOf(book) ??
        twoDaysOf(ledger, book);
    if (fact !== null) {
        return fact;
    }
    return {
        amount: book.spent,
        entryCount: book.entryCount,
        kind: "fallback",
    };
}
