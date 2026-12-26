import { DEVICE_ZONE, namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Schema from "effect/Schema";

import { autologMonthKey, monthUsage } from "@/domain/autolog-cap";
import type { AutologUsage } from "@/domain/meta-values";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";

const Snapshot = Schema.Struct({
    startsAt: Schema.Finite,
    resetsAt: Schema.Finite,
    used: Schema.Finite,
    timeZone: Schema.String,
});
const Operation = Schema.Struct({ id: Schema.String, filedAt: Schema.Finite });
const Balance = Schema.Struct({
    accountId: Schema.NullOr(Schema.String),
    snapshot: Schema.NullOr(Snapshot),
    legacy: Schema.NullOr(Schema.Struct({ used: Schema.Finite, at: Schema.Finite })),
    pending: Schema.Array(Operation),
});
export const AutomaticLedger = Schema.Struct({ active: Balance, saved: Schema.Array(Balance) });
export type AutomaticLedger = typeof AutomaticLedger.Type;
export type Balance = typeof Balance.Type;
export type Snapshot = typeof Snapshot.Type;

function empty(accountId: string | null): Balance {
    return { accountId, snapshot: null, legacy: null, pending: [] };
}

export function migrateEntries(owner: string | null, usage: AutologUsage, now: number): AutomaticLedger {
    const used = Math.min(monthUsage(usage, now).used, FREE_FILLED_PER_MONTH);
    return { active: { ...empty(owner), legacy: used > 0 ? { used, at: now } : null }, saved: [] };
}

// A guest hands its queue to the first account only. Signed-out work starts a new queue.
export function switchEntries(state: AutomaticLedger, accountId: string | null): AutomaticLedger {
    const { active, saved } = state;
    if (active.accountId === accountId) {
        return state;
    }
    const next = saved.find((item) => item.accountId === accountId) ?? empty(accountId);
    const others = saved.filter((item) => item.accountId !== accountId);
    if (active.accountId !== null) {
        return { active: next, saved: [...others, active] };
    }
    const ids = new Map([...next.pending, ...active.pending].map((op) => [op.id, op]));
    return { active: { ...next, legacy: next.legacy ?? active.legacy, pending: [...ids.values()] }, saved: others };
}

export function currentEntries(balance: Balance, now: number) {
    const { snapshot, legacy, pending } = balance;
    const inMonth = snapshot !== null && now >= snapshot.startsAt && now < snapshot.resetsAt;
    const clock = zonedCalendar((snapshot ? namedZone(snapshot.timeZone) : null) ?? DEVICE_ZONE);
    const start = inMonth ? snapshot.startsAt : clock.monthPeriodStart(new Date(now)).getTime();
    const end = inMonth ? snapshot.resetsAt : clock.monthPeriodStart(new Date(now), 1, 1).getTime();
    const local = pending.filter((op) => op.filedAt >= start && op.filedAt < end).length;
    const carry = legacy && legacy.at >= start && legacy.at < end ? legacy.used : 0;
    return Math.min(FREE_FILLED_PER_MONTH, Math.max(inMonth ? snapshot.used : 0, carry) + local);
}

export function projectEntries(usage: AutologUsage, state: AutomaticLedger | null, now: number): AutologUsage {
    if (!state) {
        return usage;
    }
    return {
        ...usage,
        [autologMonthKey(now)]: { held: monthUsage(usage, now).held, used: currentEntries(state.active, now) },
    };
}

export function queueEntry(state: AutomaticLedger, id: string, filedAt: number): AutomaticLedger {
    const { active } = state;
    if (active.pending.some((op) => op.id === id)) {
        return state;
    }
    return { ...state, active: { ...active, pending: [...active.pending, { id, filedAt }] } };
}

export function entryBatch(balance: Balance) {
    if (balance.accountId === null) {
        return null;
    }
    return {
        accountId: balance.accountId,
        operations: balance.pending.slice(0, 100),
        ...(balance.legacy && { legacy: balance.legacy }),
    };
}

// An acknowledgement only retires the operations sent by this request, including after account switches.
export function acknowledgeEntries(
    state: AutomaticLedger,
    batch: NonNullable<ReturnType<typeof entryBatch>>,
    snapshot: Snapshot
): AutomaticLedger {
    const acknowledged = new Set(batch.operations.map((op) => op.id));
    function update(balance: Balance): Balance {
        if (balance.accountId !== batch.accountId) {
            return balance;
        }
        const old = balance.snapshot;
        const stale =
            old &&
            (old.startsAt > snapshot.startsAt || (old.startsAt === snapshot.startsAt && old.used > snapshot.used));
        return {
            ...balance,
            snapshot: stale ? old : snapshot,
            legacy: batch.legacy ? null : balance.legacy,
            pending: balance.pending.filter((op) => !acknowledged.has(op.id)),
        };
    }
    return { active: update(state.active), saved: state.saved.map(update) };
}
