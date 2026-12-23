import { descriptorKey, isMatchableKey } from "@outlayr/money/merchant-key";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone, ZonedCalendar } from "@outlayr/money/zoned-calendar";

import { LAST_DAY, payDates, paydaysFrom, twiceOn } from "./payday";
import type { PayPattern, PayRhythm } from "./payday";

export interface IncomeEntry {
    accountId: string | null;
    amount: number;
    categoryId: string | null;
    /** The preset behind the category, whatever its name was changed to. */
    categoryPreset: string | null;
    currency: string | null;
    date: Date;
    feeForId: string | null;
    note: string;
    onceRecurring: boolean;
    recurringType: number;
    transferId: string | null;
}

export interface DetectedPayday {
    count: number;
    /** What "Not a payday" remembers. */
    key: string;
    latest: IncomeEntry;
    /** The last deposits, oldest first. */
    logged: Date[];
    /** The first payday after today and after the last deposit. */
    next: Date;
    pattern: PayPattern;
    /** Every deposit was the same amount, so the copy can state it as a fact. */
    steady: boolean;
}

interface Deposit {
    day: Date;
    entry: IncomeEntry;
}

interface Fit {
    cost: number;
    next: Date;
    pattern: PayPattern;
}

const DAY_MS = 86_400_000;
/** The longest history a pattern is checked against, and the window that holds that many monthly paydays. */
const LONGEST_RUN = 6;
export const PAYDAY_HISTORY_DAYS = 200;
const STEADY_TOLERANCE = 0.02;
const VARYING_TOLERANCE = 0.35;

const FEWEST = { fortnightly: 2, monthly: 2, twice: 2, weekly: 3 } as const satisfies Record<PayRhythm, number>;
/** How far from its date a deposit may land. A bank holiday moves weekly pay by a day. */
const SLACK_DAYS = { fortnightly: 1, monthly: 3, twice: 3, weekly: 1 } as const satisfies Record<PayRhythm, number>;
/** Half a cycle without a deposit reads as stopped, not late. */
const LATE_DAYS = { fortnightly: 7, monthly: 15, twice: 8, weekly: 4 } as const satisfies Record<PayRhythm, number>;
const PER_MONTH = { fortnightly: 26 / 12, monthly: 1, twice: 2, weekly: 52 / 12 } as const satisfies Record<
    PayRhythm,
    number
>;

// Several patterns can explain the same few deposits, so these only settle ties: a day of real drift costs 1.
const WEEKEND_COST = 0.2;
const ODD_DAY_COST = { monthly: 0.1, twice: 0.3 } as const;
const FORTNIGHT_COST = 0.15;

/** The days employers name. The rest are candidates only once a deposit landed on them. */
const USUAL_DAYS: ReadonlySet<number> = new Set([1, 15, LAST_DAY]);
/** Money that can arrive on a rhythm without being pay. */
const NOT_PAY: ReadonlySet<string> = new Set(["Bonus", "Gifts", "Interest", "Investments", "Refund"]);

const SATURDAY = 6;
const SUNDAY = 0;

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const upper = sorted[middle] ?? 0;
    return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

function within(amounts: readonly number[], tolerance: number): boolean {
    const middle = median(amounts);
    return amounts.every((amount) => Math.abs(amount - middle) <= middle * tolerance);
}

function daysBetween(from: Date, to: Date): number {
    // Rounded: a clock change makes one of these days 23 or 25 hours long.
    return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

function patternsFor(run: readonly Deposit[], calendar: ZonedCalendar): PayPattern[] {
    const parts = run.map(({ day }) => calendar.parts(day.getTime()));
    const weekdays = [...new Set(parts.map(({ weekday }) => weekday))];
    const days = [...new Set([...USUAL_DAYS, ...parts.map(({ date }) => date)])];
    return [
        ...weekdays.flatMap((weekday): PayPattern[] => [
            { kind: "weekly", weekday },
            { kind: "fortnightly", weekday },
        ]),
        ...days.map((day): PayPattern => ({ day, kind: "monthly" })),
        ...days.flatMap((first) =>
            days
                .filter((second) => {
                    const apart = Math.min(second, 30) - first;
                    return apart >= 13 && apart <= 17;
                })
                .map((second) => twiceOn(first, second))
        ),
    ];
}

/** Null when the deposit is too far from the date it should have landed on. */
function driftCost(expected: Date, actual: Date, slack: number, calendar: ZonedCalendar): number | null {
    const off = daysBetween(expected, actual);
    if (off === 0) {
        return 0;
    }
    const { weekday } = calendar.parts(expected.getTime());
    // Pay due on a weekend arrives the Friday before or the Monday after.
    if ((weekday === SATURDAY && (off === -1 || off === 2)) || (weekday === SUNDAY && (off === -2 || off === 1))) {
        return WEEKEND_COST;
    }
    return Math.abs(off) <= slack ? Math.abs(off) : null;
}

function patternCost(pattern: PayPattern): number {
    switch (pattern.kind) {
        case "monthly": {
            return USUAL_DAYS.has(pattern.day) ? 0 : ODD_DAY_COST.monthly;
        }
        case "twice": {
            return pattern.days.filter((day) => !USUAL_DAYS.has(day)).length * ODD_DAY_COST.twice;
        }
        case "fortnightly": {
            return FORTNIGHT_COST;
        }
        case "weekly": {
            return 0;
        }
        default: {
            const unhandled: never = pattern;
            return unhandled;
        }
    }
}

/** Matches each deposit to the pattern's next date in turn, so a missed or an extra payday rules the pattern out. */
function fitOf(
    pattern: PayPattern,
    run: readonly Deposit[],
    today: Date,
    zone: LedgerZone,
    calendar: ZonedCalendar
): Fit | null {
    const [first] = run;
    if (first === undefined || run.length < FEWEST[pattern.kind]) {
        return null;
    }
    const slack = SLACK_DAYS[pattern.kind];
    let best: Fit | null = null;
    for (const start of payDates(pattern, calendar.addDays(first.day, -slack), 2, zone)) {
        const expected = paydaysFrom(pattern, start, run.length + 1, zone);
        let drift = 0;
        const fits = run.every(({ day }, index) => {
            const date = expected[index];
            const cost = date === undefined ? null : driftCost(date, day, slack, calendar);
            drift += cost ?? 0;
            return cost !== null;
        });
        const due = expected.at(-1);
        if (!fits || due === undefined || drift > run.length || daysBetween(due, today) > LATE_DAYS[pattern.kind]) {
            continue;
        }
        const next = due.getTime() > today.getTime() ? due : paydaysFrom(pattern, due, 2, zone)[1];
        const cost = drift + patternCost(pattern);
        if (next !== undefined && (best === null || cost < best.cost)) {
            best = { cost, next, pattern };
        }
    }
    return best;
}

function detectGroup(key: string, entries: readonly IncomeEntry[], now: Date, zone: LedgerZone): DetectedPayday | null {
    if (entries.some((entry) => entry.recurringType > 0 || entry.onceRecurring)) {
        return null;
    }
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfDay(now);
    // Two rows on one day are one payday: a duplicate, or pay split in two. The larger is the closer figure.
    const byDay = new Map<string, Deposit>();
    for (const entry of [...entries].sort((a, b) => a.date.getTime() - b.date.getTime())) {
        const dayKey = calendar.dayKey(entry.date.getTime());
        const kept = byDay.get(dayKey);
        if (kept === undefined || entry.amount > kept.entry.amount) {
            byDay.set(dayKey, { day: calendar.startOfDay(entry.date), entry });
        }
    }
    const deposits = [...byDay.values()];
    for (let size = Math.min(deposits.length, LONGEST_RUN); size >= 2; size -= 1) {
        const run = deposits.slice(-size);
        const amounts = run.map(({ entry }) => entry.amount);
        const steady = within(amounts, STEADY_TOLERANCE);
        // Two deposits always have some rhythm. They count only as the whole history, at one amount.
        const enough = size > 2 ? within(amounts, VARYING_TOLERANCE) : steady && deposits.length === 2;
        if (!enough) {
            continue;
        }
        let best: Fit | null = null;
        for (const pattern of patternsFor(run, calendar)) {
            const fit = fitOf(pattern, run, today, zone, calendar);
            if (fit !== null && (best === null || fit.cost < best.cost)) {
                best = fit;
            }
        }
        const latest = run.at(-1);
        if (best !== null && latest !== undefined) {
            return {
                count: size,
                key,
                latest: latest.entry,
                logged: run.slice(-2).map(({ day }) => day),
                next: best.next,
                pattern: best.pattern,
                steady,
            };
        }
    }
    return null;
}

function detectBy(
    entries: readonly IncomeEntry[],
    keyOf: (entry: IncomeEntry) => string | null,
    now: Date,
    zone: LedgerZone
): DetectedPayday[] {
    const groups = new Map<string, IncomeEntry[]>();
    for (const entry of entries) {
        const key = keyOf(entry);
        if (key === null) {
            continue;
        }
        const scoped = `${key}|${entry.currency ?? ""}`;
        const group = groups.get(scoped);
        if (group) {
            group.push(entry);
        } else {
            groups.set(scoped, [entry]);
        }
    }
    return [...groups].flatMap(([key, group]) => detectGroup(key, group, now, zone) ?? []);
}

const monthlyWorth = ({ latest, pattern }: DetectedPayday) => latest.amount * PER_MONTH[pattern.kind];

/** Paydays the logged income points to, the largest first. `entries` holds past income and any repeating income. */
export function detectPaydays(entries: readonly IncomeEntry[], now: Date, zone: LedgerZone): DetectedPayday[] {
    const pay = entries.filter(
        (entry) =>
            entry.amount > 0 &&
            entry.transferId === null &&
            entry.feeForId === null &&
            !NOT_PAY.has(entry.categoryPreset ?? "")
    );
    const byName = detectBy(
        pay,
        ({ categoryId, note }) => {
            const key = descriptorKey(note);
            if (isMatchableKey(key)) {
                return key;
            }
            return categoryId === null ? null : `#${categoryId}`;
        },
        now,
        zone
    );
    // Names like "Salary November" never repeat, but the Paycheck category they are filed under does.
    const detected =
        byName.length > 0
            ? byName
            : detectBy(
                  pay,
                  ({ categoryId, categoryPreset }) => (categoryPreset === "Paycheck" ? `#${categoryId}` : null),
                  now,
                  zone
              );
    return [...detected].sort((a, b) => monthlyWorth(b) - monthlyWorth(a));
}
