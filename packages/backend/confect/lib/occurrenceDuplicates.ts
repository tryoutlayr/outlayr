import { utcDateString } from "@outlayr/money/dates";
import { ERASED_DATE } from "@outlayr/money/erase";
import { DAY_MS } from "@outlayr/money/ledger-zone";
import { occurrenceId, occurrenceSlot, readOccurrencePeriod } from "@outlayr/money/occurrence";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { replicated, transactionColumns } from "./syncTables";

export const compared = [
    "amount",
    "currency",
    "income",
    "accountId",
    "categoryId",
    "note",
    "details",
    "emoji",
    "icon",
    "customColor",
    "imageColor",
    "imageKey",
    "exchangeRateType",
    "paidVia",
    "receipt",
    "uncleared",
    "unreviewed",
] as const;

export const rowFields = [
    "localId",
    "seq",
    "date",
    "deletedAt",
    "restoredAt",
    "updatedAt",
    "onceRecurring",
    "recurringType",
    "recurringCoefficient",
    "recurringAnchorDay",
    "recurringEndDate",
    "feeForId",
    "occurrencePeriod",
    "installmentId",
    "transferId",
    ...compared,
] as const;
export const OccurrenceRow = Schema.Struct(Struct.pick({ ...replicated, ...transactionColumns }, rowFields));
type Row = typeof OccurrenceRow.Type;

export const stampKeys = ["localId", "updatedAt", "seq"] as const;
const stamp = Struct.pick(replicated, stampKeys);
export const DuplicateGroup = Schema.Struct({
    winner: Schema.Struct(stamp),
    // Absent while planning. A write needs the fee its review saw, or null for none.
    losers: Schema.Array(
        Schema.Struct({ ...stamp, date: Schema.Number, fee: Schema.optional(Schema.NullOr(Schema.Struct(stamp))) })
    ),
});
export const Skipped = Schema.Struct({
    reason: Schema.Literals(["shortStep", "installment", "differs", "slot", "edited", "cadence", "legacy"]),
    localIds: Schema.Array(Schema.String),
});

const SAME_STEP_MS = 23 * 3_600_000;

function childrenByParent(rows: readonly Row[]) {
    const children = new Map<string, Row>();
    const days = new Map<string, Date>();
    for (const row of rows) {
        if (row.feeForId == null && row.onceRecurring && row.date !== ERASED_DATE.getTime()) {
            children.set(row.localId, row);
            days.set(utcDateString(row.date), new Date(row.date));
        }
    }
    const families = new Map<string, Row[]>();
    for (const parent of rows) {
        if (parent.feeForId != null || (!parent.onceRecurring && parent.recurringType === 0)) {
            continue;
        }
        for (const [day, date] of days) {
            const child = children.get(occurrenceId(parent.localId, date));
            if (child && child.localId !== parent.localId && utcDateString(child.date) === day) {
                const family = families.get(parent.localId) ?? [];
                family.push(child);
                families.set(parent.localId, family);
            }
        }
    }
    return families;
}

// Check non-neighbors too. Two shorter gaps can hide a daily step between the endpoints.
function shortStep(family: Row[]) {
    let left = 0;
    for (const row of family) {
        let start = family[left];
        while (start && row.date - start.date >= 6 * DAY_MS) {
            left += 1;
            start = family[left];
        }
        if (start && row.date - start.date >= SAME_STEP_MS) {
            return true;
        }
    }
    return false;
}

// In date order every union adds a singleton to the preceding set. Its members can
// point straight to that set without ever needing to change representatives.
function partition(family: Row[], rejected: boolean) {
    const membership = new Map<Row, Row[]>();
    for (const [index, row] of family.entries()) {
        const previous = family[index - 1];
        const join = !rejected && previous && row.date - previous.date < SAME_STEP_MS;
        const members = (join && membership.get(previous)) || [];
        members.push(row);
        membership.set(row, members);
    }
    return new Set(membership.values());
}

// Same test as native's occurrenceEdited. A handover also moves the stamp, and a native device
// holding that copy would restore it, so a retired copy counts as edited too.
export function edited(row: Pick<Row, "date" | "occurrencePeriod" | "restoredAt" | "updatedAt">) {
    const period = readOccurrencePeriod(row.occurrencePeriod);
    return (
        row.restoredAt != null || (period !== null && (row.date !== period.date || row.updatedAt !== period.created))
    );
}

function chooseWinner(live: Row[]) {
    if (live.some((row) => row.installmentId != null || row.transferId != null)) {
        return { reason: "installment" } as const;
    }
    const [first] = live;
    if (first && live.some((row) => compared.some((key) => (row[key] ?? null) !== (first[key] ?? null)))) {
        return { reason: "differs" } as const;
    }
    const slots = new Set<string>();
    for (const { occurrencePeriod } of live) {
        if (occurrencePeriod?.includes("|")) {
            slots.add(occurrenceSlot(occurrencePeriod));
        }
    }
    if (slots.size > 1) {
        return { reason: "slot" } as const;
    }
    // A copy whose schedule differs may be the only one carrying it.
    const rules = new Set(
        live.map((row) =>
            JSON.stringify([row.recurringType, row.recurringCoefficient, row.recurringAnchorDay, row.recurringEndDate])
        )
    );
    if (rules.size > 1) {
        return { reason: "cadence" } as const;
    }
    // Any edited copy may hold the change the user meant to keep. Leave the set for review.
    if (live.some((row) => edited(row))) {
        return { reason: "edited" } as const;
    }
    // Without a generation stamp an edit is invisible, and daily charges or another schedule version may write
    // none. Such a set is only reported.
    if (live.some((row) => readOccurrencePeriod(row.occurrencePeriod) === null)) {
        return { reason: "legacy" } as const;
    }
    return live.reduce((a, b) => (a.localId < b.localId ? a : b));
}

export function planOccurrenceDuplicates(rows: readonly Row[]) {
    const groups: (typeof DuplicateGroup.Type)[] = [];
    const skipped: (typeof Skipped.Type)[] = [];
    const families = childrenByParent(rows);
    const roots = new Set(families.keys());
    for (const children of families.values()) {
        for (const child of children) {
            roots.delete(child.localId);
        }
    }

    // Each child has just one parent. Finish the parent class before joining its children, so a
    // short step on a later fork can veto the whole family before any of its rows are joined.
    const pending = Array.from(roots, (id) => [id]);
    for (const parents of pending) {
        const family = parents.flatMap((id) => families.get(id) ?? []).sort((a, b) => a.date - b.date);
        const reject = shortStep(family);
        if (reject) {
            skipped.push({ reason: "shortStep", localIds: family.map((row) => row.localId) });
        }
        for (const members of partition(family, reject)) {
            const parentsWithChildren = members.map((row) => row.localId).filter((id) => families.has(id));
            if (parentsWithChildren.length > 0) {
                pending.push(parentsWithChildren);
            }
            const live = members.filter((row) => row.deletedAt === null);
            if (live.length < 2) {
                continue;
            }
            const winner = chooseWinner(live);
            if ("reason" in winner) {
                skipped.push({ reason: winner.reason, localIds: live.map((row) => row.localId) });
                continue;
            }
            groups.push({
                winner: Struct.pick(winner, stampKeys),
                losers: live.filter((row) => row !== winner).map((row) => Struct.pick(row, [...stampKeys, "date"])),
            });
        }
    }
    return { groups, skipped };
}
