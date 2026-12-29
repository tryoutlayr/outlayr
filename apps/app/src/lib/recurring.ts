import { activePauses, seedOf } from "@outlayr/backend/confect/lib/recurringBook";
import type { Pause, RecurringBook, Seed } from "@outlayr/backend/confect/lib/recurringBook";
import { decimalsFor } from "@outlayr/money/currency";
import { isoDay, wallDay } from "@outlayr/money/ledger-zone";
import { merchantKey } from "@outlayr/money/merchant-key";
import { occurrenceId } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { chargeAt, firstFrom, isCarrier, standingOf, walk } from "@outlayr/money/schedule";
import type { Chain, Charge, ScheduleClock, Standing } from "@outlayr/money/schedule";
import { median } from "@outlayr/money/stats";
import { monthlyChargeCount } from "@outlayr/money/subscription-cost";
import { valueDatedRowsIn } from "@outlayr/money/valuation";

import type { Ledger } from "./dashboard-series-ledger";
import { addDays, daysBetween } from "./ledger";

/** Takes back one write's change to the book, leaving whatever changed since. */
export function reverted(current: RecurringBook, before: RecurringBook, after: RecurringBook): RecurringBook {
    const was = new Map(before.paused.map((pause) => [pause.fromId, pause]));
    const now = new Map(after.paused.map((pause) => [pause.fromId, pause]));
    const touched = new Set(
        [...was.keys(), ...now.keys()].filter((id) => JSON.stringify(was.get(id)) !== JSON.stringify(now.get(id)))
    );
    const added = after.dismissed.filter((key) => !before.dismissed.includes(key));
    const removed = before.dismissed.filter((key) => !after.dismissed.includes(key));
    return {
        dismissed: [
            ...current.dismissed.filter((key) => !added.includes(key)),
            ...removed.filter((key) => !current.dismissed.includes(key)),
        ],
        paused: [
            ...current.paused.filter((pause) => !touched.has(pause.fromId)),
            ...before.paused.filter((pause) => touched.has(pause.fromId)),
        ],
    };
}

type Doc = Ledger["books"]["transactions"][number];
/** The charges of a chain landing from `from` through `to`, both ISO days. */
export function chargesIn(chain: Chain, from: string, to: string, offsetAt: Ledger["offsetAt"]): Charge[] {
    const found: Charge[] = [];
    for (const wallMs of walk(chain)) {
        const day = wallDay(new Date(wallMs));
        if (day > to) {
            break;
        }
        if (day >= from) {
            found.push(chargeAt(wallMs, offsetAt));
        }
    }
    return found;
}

export interface Schedule extends Standing {
    carrier: Doc | null;
    id: string;
    key: string;
    name: string;
    pause: Pause | null;
    perMonth: number;
    seed: Seed;
    startDay: string;
    /** No rate converts the charge: `worth` is 0, so totals leave it out. */
    unvalued: boolean;
    worth: number;
}

export interface HistoryEntry {
    accountId: string | null;
    amount: number;
    at: number;
    categoryId: string | null;
    currency: string;
    day: string;
    id: string;
    /** No rate converts it: `worth` is 0 and it shows its own `amount`. */
    unvalued?: boolean;
    worth: number;
}

/** The row `loggedCharge` hands the chain to, so an open panel can follow it through the write. */
export const carriedId = (schedule: Schedule, charge: Charge) =>
    schedule.carrier === null ? schedule.id : occurrenceId(schedule.seed.localId, new Date(charge.at));

/** The move between the newest two logged charges, when the price actually changed. */
export function lastPriceChange(entries: readonly HistoryEntry[]) {
    const [latest, before] = entries.toSorted((a, b) => b.at - a.at);
    if (!latest || !before || latest.currency !== before.currency) {
        return null;
    }
    // The original amount, since a rate move alone would otherwise read as a price change.
    const change = latest.amount - before.amount;
    const halfMinorUnit = 10 ** -decimalsFor(latest.currency) / 2;
    return Math.abs(change) < halfMinorUnit ? null : { before, change, currency: latest.currency, latest };
}

/** A schedule's cost over a year: the charge, the charges a month, twelve months. */
export const perYearOf = (worth: number, type: number, every: number) => worth * monthlyChargeCount(type, every) * 12;

export interface Candidate {
    accountId: string | null;
    amount: number;
    categoryId: string | null;
    currency: string;
    entries: readonly HistoryEntry[];
    every: number;
    gap: number;
    income: boolean;
    key: string;
    name: string;
    next: Charge;
    perMonth: number;
    since: string;
    total: number;
    type: number;
    worth: number;
}

export interface RecurringModel {
    candidates: readonly Candidate[];
    history: ReadonlyMap<string, readonly HistoryEntry[]>;
    schedules: readonly Schedule[];
}

/** The chain a confirmation writes, anchored on the newest entry, which is what keeps a 31st after a short month. */
export function candidateChain(candidate: Candidate, offsetAt: Ledger["offsetAt"]): Chain {
    const [latest] = candidate.entries.toSorted((a, b) => b.at - a.at);
    const start = latest?.at ?? candidate.next.at;
    return {
        anchor: new Date(start + offsetAt(start)).getUTCDate(),
        endDay: null,
        every: candidate.every,
        start,
        type: candidate.type,
    };
}

function chainedCharges(first: Charge, chain: Chain, offsetAt: Ledger["offsetAt"], count: number): Charge[] {
    const found = [first];
    for (const wallMs of walk({ ...chain, start: first.at + offsetAt(first.at) })) {
        if (found.length >= count) {
            break;
        }
        found.push(chargeAt(wallMs, offsetAt));
    }
    return found;
}

/** The charges a confirmation would produce, from the candidate's next one. */
export function candidateCharges(candidate: Candidate, offsetAt: Ledger["offsetAt"], count: number): Charge[] {
    return chainedCharges(candidate.next, candidateChain(candidate, offsetAt), offsetAt, count);
}

const isPlain = (doc: Doc) => doc.deletedAt === null && !doc.feeForId && !doc.transferId && !doc.installmentId;

const matchOf = (note: string, categoryId: string | null, income: boolean) =>
    `${merchantKey(note) || `#${categoryId ?? ""}`}|${income}`;

/** Null when no rate converts it, so a total leaves it out and the row shows only its own amount. */
function worthAt(ledger: Pick<Ledger, "currency" | "rates">, seed: Seed, at: number) {
    const [value] = valueDatedRowsIn([{ ...seed, date: new Date(at) }], ledger.currency, ledger.rates);
    return value ?? null;
}

function scheduleOf(
    ledger: ScheduleClock & Pick<Ledger, "currency" | "rates">,
    seed: Seed,
    carrier: Doc | null,
    pause: Pause | null,
    nameOf: (seed: Seed) => string
): Schedule {
    const { now, offsetAt } = ledger;
    const standing = standingOf(ledger, seed, pause && { carrier });
    const { due, next, state } = standing;
    const value = worthAt(ledger, seed, (due[0] ?? next)?.at ?? now);
    const worth = value ?? 0;
    return {
        ...standing,
        carrier,
        id: pause?.fromId ?? seed.localId,
        key: matchOf(seed.note, seed.categoryId, seed.income),
        name: nameOf(seed),
        pause,
        perMonth: state === "active" ? worth * monthlyChargeCount(seed.recurringType, seed.recurringCoefficient) : 0,
        seed,
        startDay: isoDay(seed.date, offsetAt(seed.date)),
        unvalued: value === null,
        worth,
    };
}

interface Cadence {
    every: number;
    max: number;
    min: number;
    type: number;
}

const CADENCES: readonly Cadence[] = [
    { every: 1, max: 8, min: 6, type: RECURRING_TYPE.weekly },
    { every: 2, max: 16, min: 13, type: RECURRING_TYPE.weekly },
    { every: 1, max: 35, min: 26, type: RECURRING_TYPE.monthly },
    { every: 2, max: 66, min: 56, type: RECURRING_TYPE.monthly },
    { every: 3, max: 97, min: 85, type: RECURRING_TYPE.monthly },
    { every: 6, max: 190, min: 175, type: RECURRING_TYPE.monthly },
    { every: 1, max: 380, min: 350, type: RECURRING_TYPE.yearly },
];

const LONG_GAP = 150;
const AMOUNT_DRIFT = 0.15;
const MIN_SEEN = 3;
const STALE_AFTER = 1.5;

/** Same merchant, a steady amount and a steady gap: what a subscription nobody marked looks like. */
export function cadenceOf(entries: readonly Pick<HistoryEntry, "amount" | "day">[], today: string): Cadence | null {
    const days = entries.map((entry) => entry.day).toSorted();
    const gaps = days.slice(1).map((day, index) => daysBetween(days[index] ?? day, day));
    if (gaps.length === 0 || gaps.includes(0)) {
        return null;
    }
    const gap = median(gaps) ?? 0;
    const cadence = CADENCES.find((each) => gap >= each.min && gap <= each.max);
    if (!cadence || entries.length < (cadence.min > LONG_GAP ? 2 : MIN_SEEN)) {
        return null;
    }
    if (!gaps.every((each) => each >= cadence.min && each <= cadence.max)) {
        return null;
    }
    const amounts = entries.map((entry) => entry.amount);
    const typical = median(amounts) ?? 0;
    if (!amounts.every((amount) => Math.abs(amount - typical) <= typical * AMOUNT_DRIFT)) {
        return null;
    }
    const last = days.at(-1) ?? today;
    return daysBetween(last, today) > cadence.max * STALE_AFTER ? null : cadence;
}

export function recurringModel(
    ledger: ScheduleClock & Pick<Ledger, "books" | "currency" | "rates" | "rows">,
    book: RecurringBook,
    nameOf: (seed: Seed) => string
): RecurringModel {
    const { books, offsetAt, today } = ledger;
    const pauses = activePauses(book, today);
    const byId = new Map(books.transactions.map((doc) => [doc.localId, doc]));
    const hidden = new Set(pauses.flatMap((pause) => (pause.toId === null ? [] : [pause.toId])));
    const live = books.transactions.filter((doc) => isCarrier(doc) && !hidden.has(doc.localId));
    const schedules = [
        ...live.map((doc) => scheduleOf(ledger, seedOf(doc), doc, null, nameOf)),
        ...pauses.map((pause) => {
            const carrier = pause.toId === null ? undefined : byId.get(pause.toId);
            const alive = carrier?.deletedAt === null ? carrier : null;
            return scheduleOf(ledger, alive ? seedOf(alive) : pause.seed, alive, pause, nameOf);
        }),
    ];

    const valuedOf = new Map(ledger.rows.map((row) => [row.id, row]));
    const entryOf = (doc: Doc): HistoryEntry => ({
        accountId: doc.accountId ?? null,
        amount: doc.amount,
        at: doc.date,
        categoryId: doc.categoryId,
        currency: doc.currency ?? ledger.currency,
        day: isoDay(doc.date, offsetAt(doc.date)),
        id: doc.localId,
        unvalued: valuedOf.get(doc.localId)?.unvalued ?? false,
        worth: valuedOf.get(doc.localId)?.amount ?? 0,
    });
    const happened = books.transactions
        .filter((doc) => isPlain(doc) && doc.date <= ledger.now)
        .toSorted((a, b) => b.date - a.date);

    const linked = new Map<string, HistoryEntry[]>();
    for (const doc of happened) {
        if (doc.onceRecurring || doc.recurringType > RECURRING_TYPE.none) {
            const key = matchOf(doc.note, doc.categoryId, doc.income);
            linked.set(key, [...(linked.get(key) ?? []), entryOf(doc)]);
        }
    }
    const sharing = Map.groupBy(schedules, (schedule) => schedule.key);
    // Merchants like Apple bill several schedules, so a shared key splits by price and currency.
    const historyOf = (schedule: Schedule) => {
        const entries = linked.get(schedule.key) ?? [];
        const { amount, currency } = schedule.seed;
        return (sharing.get(schedule.key)?.length ?? 0) > 1
            ? entries.filter((entry) => entry.amount === amount && entry.currency === (currency ?? ledger.currency))
            : entries;
    };
    const history = new Map(schedules.map((schedule) => [schedule.id, historyOf(schedule)]));

    const taken = new Set(schedules.map((schedule) => schedule.key));
    const dismissed = new Set(book.dismissed);
    const groups = new Map<string, Doc[]>();
    for (const doc of happened) {
        const merchant = merchantKey(doc.note);
        if (merchant !== "") {
            const key = `${merchant}|${doc.income}|${doc.currency ?? ""}`;
            groups.set(key, [...(groups.get(key) ?? []), doc]);
        }
    }
    const candidates = [...groups].flatMap(([key, docs]): Candidate[] => {
        const [latest] = docs;
        if (
            latest === undefined ||
            dismissed.has(key) ||
            taken.has(matchOf(latest.note, null, latest.income)) ||
            docs.some((doc) => doc.onceRecurring || doc.recurringType > RECURRING_TYPE.none)
        ) {
            return [];
        }
        const entries = docs.map(entryOf);
        const cadence = cadenceOf(entries, today);
        if (!cadence) {
            return [];
        }
        const chain: Chain = {
            anchor: new Date(latest.date + offsetAt(latest.date)).getUTCDate(),
            endDay: null,
            every: cadence.every,
            start: latest.date + offsetAt(latest.date),
            type: cadence.type,
        };
        const next = firstFrom(chain, today, offsetAt);
        if (!next) {
            return [];
        }
        const worth = worthAt(ledger, seedOf(latest), next.at);
        // Its price in the main currency is what the suggestion asks about, so it waits for a rate.
        if (worth === null) {
            return [];
        }
        return [
            {
                accountId: latest.accountId ?? null,
                amount: latest.amount,
                categoryId: latest.categoryId,
                currency: latest.currency ?? ledger.currency,
                entries,
                every: cadence.every,
                gap: Math.round(
                    median(
                        entries.slice(1).map((entry, index) => daysBetween(entry.day, entries[index]?.day ?? entry.day))
                    ) ?? 0
                ),
                income: latest.income,
                key,
                name: latest.note.trim(),
                next,
                perMonth: worth * monthlyChargeCount(cadence.type, cadence.every),
                since: entries.at(-1)?.day ?? today,
                total: entries.reduce((sum, entry) => sum + entry.worth, 0),
                type: cadence.type,
                worth,
            },
        ];
    });

    return {
        candidates: candidates.toSorted((a, b) => b.perMonth - a.perMonth),
        history,
        schedules,
    };
}

export const isActive = (schedule: Schedule) => schedule.state === "active";

export type UpcomingGroup = "later" | "missed" | "today" | "tomorrow" | `month:${string}`;

export interface UpcomingRow {
    charge: Charge;
    due: boolean;
    group: UpcomingGroup;
    schedule: Schedule;
}

const UPCOMING_DAYS = 30;

/** What is due and what lands in the next 30 days; a chain with nothing in that window shows its next charge last. */
export function upcomingOf(model: RecurringModel, ledger: ScheduleClock, days = UPCOMING_DAYS): UpcomingRow[] {
    const { offsetAt, today } = ledger;
    const tomorrow = addDays(today, 1);
    const until = addDays(today, days);
    const groupOf = (day: string): UpcomingGroup => {
        if (day < today) {
            return "missed";
        }
        if (day === today) {
            return "today";
        }
        return day === tomorrow ? "tomorrow" : `month:${day.slice(0, 7)}`;
    };
    const rows: UpcomingRow[] = [];
    const later: UpcomingRow[] = [];
    for (const schedule of model.schedules.filter(isActive)) {
        for (const charge of schedule.due) {
            rows.push({ charge, due: true, group: groupOf(charge.day), schedule });
        }
        const { next } = schedule;
        if (next === null) {
            continue;
        }
        const ahead =
            next.day <= until
                ? [
                      next,
                      ...chargesIn(
                          {
                              ...schedule.chain,
                              start: next.at + offsetAt(next.at),
                          },
                          addDays(next.day, 1),
                          until,
                          offsetAt
                      ),
                  ]
                : [];
        for (const charge of ahead) {
            rows.push({ charge, due: false, group: groupOf(charge.day), schedule });
        }
        if (ahead.length === 0) {
            later.push({ charge: next, due: false, group: "later", schedule });
        }
    }
    const byDay = (a: UpcomingRow, b: UpcomingRow) =>
        a.charge.at - b.charge.at || a.schedule.name.localeCompare(b.schedule.name);
    return [...rows.toSorted(byDay), ...later.toSorted(byDay)];
}

export type EventKind = "due" | "logged" | "planned";

export interface MonthEvent {
    day: string;
    kind: EventKind;
    /** A logged charge's own amount, when no rate converts it. */
    own?: number | undefined;
    schedule: Schedule;
    worth: number;
}

/** A month's charges: what was logged, what is due and what is still to come. */
export function monthEvents(model: RecurringModel, ledger: ScheduleClock, month: string): MonthEvent[] {
    const { offsetAt } = ledger;
    const from = `${month}-01`;
    const to = addDays(wallDay(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1))), -1);
    const inMonth = (day: string) => day >= from && day <= to;
    return model.schedules.flatMap((schedule) => {
        const logged = (model.history.get(schedule.id) ?? [])
            .filter((entry) => inMonth(entry.day))
            .map((entry): MonthEvent => ({
                day: entry.day,
                kind: "logged",
                own: entry.unvalued ? entry.amount : undefined,
                schedule,
                worth: entry.worth,
            }));
        if (schedule.state !== "active") {
            return logged;
        }
        const due = schedule.due
            .filter((charge) => inMonth(charge.day))
            .map((charge): MonthEvent => ({ day: charge.day, kind: "due", schedule, worth: schedule.worth }));
        const { next } = schedule;
        const planned =
            next === null || next.day > to
                ? []
                : [
                      next,
                      ...chargesIn(
                          { ...schedule.chain, start: next.at + offsetAt(next.at) },
                          addDays(next.day, 1),
                          to,
                          offsetAt
                      ),
                  ]
                      .filter((charge) => inMonth(charge.day))
                      .map((charge): MonthEvent => ({
                          day: charge.day,
                          kind: "planned",
                          schedule,
                          worth: schedule.worth,
                      }));
        return [...logged, ...due, ...planned];
    });
}

/** The chain's next `count` charges from its next one. */
export function nextCharges(schedule: Schedule, ledger: ScheduleClock, count: number): Charge[] {
    const { next } = schedule;
    if (next === null) {
        return [];
    }
    return chainedCharges(next, schedule.chain, ledger.offsetAt, count);
}

const MONTH_AGO = 30;
const INCOME_MONTHS = 3;
const PERCENT = 100;

export function kpisOf(model: RecurringModel, ledger: ScheduleClock & Pick<Ledger, "rows">) {
    const { today } = ledger;
    const spending = model.schedules.filter((schedule) => !schedule.seed.income);
    const active = spending.filter(isActive);
    const perMonth = active.reduce((sum, schedule) => sum + schedule.perMonth, 0);
    const monthAgo = addDays(today, -MONTH_AGO);
    const before = active.reduce((sum, schedule) => {
        const then = (model.history.get(schedule.id) ?? []).find((entry) => entry.day <= monthAgo);
        return then
            ? sum + then.worth * monthlyChargeCount(schedule.seed.recurringType, schedule.seed.recurringCoefficient)
            : sum;
    }, 0);
    const monthStart = `${today.slice(0, 7)}-01`;
    const incomeFrom = wallDay(
        new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - INCOME_MONTHS, 1))
    );
    const income =
        ledger.rows
            .filter((row) => row.income && row.feeFor === null && row.day >= incomeFrom && row.day < monthStart)
            .reduce((sum, row) => sum + row.amount, 0) / INCOME_MONTHS;
    const month = monthEvents(model, ledger, today.slice(0, 7)).filter((event) => !event.schedule.seed.income);
    const due = active.flatMap((schedule) => schedule.due.map((charge) => ({ charge, schedule })));
    const detected = model.candidates.filter((candidate) => !candidate.income);
    return {
        change: before > 0 ? ((perMonth - before) / before) * PERCENT : null,
        detected: detected.reduce((sum, candidate) => sum + candidate.perMonth, 0),
        detectedCount: detected.length,
        due: due.reduce((sum, { schedule }) => sum + schedule.worth, 0),
        missed: due.filter(({ charge }) => charge.day < today).length,
        month: month.reduce((sum, event) => sum + event.worth, 0),
        monthCount: month.length,
        ofIncome: income > 0 ? Math.round((perMonth / income) * PERCENT) : null,
        pausedSaves: spending
            .filter((schedule) => schedule.state === "paused")
            .reduce(
                (sum, schedule) =>
                    sum +
                    schedule.worth *
                        monthlyChargeCount(schedule.seed.recurringType, schedule.seed.recurringCoefficient),
                0
            ),
        perMonth,
        today: due.filter(({ charge }) => charge.day === today).length,
    };
}

export type RecurringKpis = ReturnType<typeof kpisOf>;
