import { ERASED_TRANSACTION } from "@outlayr/money/erase";
import { occurrenceId, readOccurrencePeriod } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { expect, test } from "vite-plus/test";

import type { OccurrenceRow } from "./occurrenceDuplicates";
import { planOccurrenceDuplicates } from "./occurrenceDuplicates";

const parent: typeof OccurrenceRow.Type = {
    ...ERASED_TRANSACTION,
    localId: "root",
    date: Date.parse("2026-01-01T00:00Z"),
    deletedAt: null,
    updatedAt: 1,
    seq: 1,
    amount: 25,
    onceRecurring: true,
    recurringType: RECURRING_TYPE.monthly,
};

function child(source: typeof OccurrenceRow.Type, instant: string) {
    const date = Date.parse(instant);
    const step = (readOccurrencePeriod(source.occurrencePeriod)?.step ?? 0) + 1;
    return {
        ...source,
        date,
        localId: occurrenceId(source.localId, new Date(date)),
        occurrencePeriod: `${date}:${source.updatedAt}:1|rule/0/${step}/root`,
    };
}

const east = child(parent, "2026-01-31T22:00Z");
const west = child(parent, "2026-02-01T04:00Z");

test("keeps the smaller purchase id when two devices land on opposite sides of UTC midnight", () => {
    const [winner, loser] = east.localId < west.localId ? [east, west] : [west, east];
    expect(planOccurrenceDuplicates([loser, parent, winner])).toStrictEqual({
        groups: [
            {
                winner: { localId: winner.localId, updatedAt: winner.updatedAt, seq: 1 },
                losers: [{ localId: loser.localId, date: loser.date, updatedAt: loser.updatedAt, seq: 1 }],
            },
        ],
        skipped: [],
    });
});

test("joins the grandchildren of forked carriers even when their parent ids differ", () => {
    const a = child(east, "2026-02-28T22:00Z");
    const b = child(west, "2026-03-01T04:00Z");
    const { groups } = planOccurrenceDuplicates([a, west, parent, b, east]);
    const pairs = groups.map(({ winner, losers }) => [winner.localId, ...losers.map((row) => row.localId)].sort());
    expect(pairs).toStrictEqual([[east.localId, west.localId].sort(), [a.localId, b.localId].sort()]);
});

test("rejects the whole daily batch even when the second day's charge has been deleted", () => {
    const next = { ...child(parent, "2026-02-02T04:00Z"), deletedAt: 10 };
    expect(planOccurrenceDuplicates([parent, west, east, next])).toStrictEqual({
        groups: [],
        skipped: [{ reason: "shortStep", localIds: [east.localId, west.localId, next.localId] }],
    });
});

test("leaves different amounts alone", () => {
    expect(planOccurrenceDuplicates([parent, east, { ...west, amount: 26 }])).toStrictEqual({
        groups: [],
        skipped: [{ reason: "differs", localIds: [east.localId, west.localId] }],
    });
});

test("a short step on the other fork vetoes a pair before the grandchildren are joined", () => {
    const a = child(east, "2026-02-28T22:00Z");
    const b = child(east, "2026-03-01T04:00Z");
    const c = child(west, "2026-03-01T22:00Z");
    const { groups, skipped } = planOccurrenceDuplicates([a, b, c, east, west, parent]);
    expect(groups).toHaveLength(1);
    expect(skipped).toStrictEqual([{ reason: "shortStep", localIds: [a.localId, b.localId, c.localId] }]);
});

test("leaves a set with an edited copy or a lone schedule carrier for review", () => {
    const [smaller, larger] = east.localId < west.localId ? [east, west] : [west, east];
    const edited = { ...larger, updatedAt: 2 };
    expect(planOccurrenceDuplicates([parent, smaller, edited]).skipped[0].reason).toBe("edited");

    const retired = { ...smaller, recurringType: RECURRING_TYPE.none };
    expect(planOccurrenceDuplicates([parent, retired, larger]).skipped[0].reason).toBe("cadence");
});

test("only reports a set with an unstamped copy, like daily charges 22 hours apart across a clock change", () => {
    const daily = { ...parent, recurringType: RECURRING_TYPE.daily };
    const first = { ...child(daily, "2026-03-28T23:00Z"), occurrencePeriod: null };
    const second = { ...child(daily, "2026-03-29T21:00Z"), occurrencePeriod: null };
    const [smaller, larger] = first.localId < second.localId ? [first, second] : [second, first];
    const stamped = child(daily, new Date(larger.date).toISOString());
    expect(planOccurrenceDuplicates([daily, smaller, stamped]).skipped[0].reason).toBe("legacy");
    expect(planOccurrenceDuplicates([daily, first, second])).toStrictEqual({
        groups: [],
        skipped: [{ reason: "legacy", localIds: [first.localId, second.localId] }],
    });
});

test("does not merge different generated slots on nearby dates", () => {
    const first = { ...east, occurrencePeriod: `${east.date}:1:1|monthly/0/1/root` };
    const second = { ...west, occurrencePeriod: `${west.date}:1:1|monthly/0/2/root` };
    expect(planOccurrenceDuplicates([parent, first, second])).toStrictEqual({
        groups: [],
        skipped: [{ reason: "slot", localIds: [east.localId, west.localId] }],
    });
});
