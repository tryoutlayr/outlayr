import { merchantKey } from "@outlayr/money/merchant-key";

import { UNCATEGORIZED_ID, foldParts, partsBetween, rowsBetween, total } from "../../../../lib/dashboard-series-ledger";
import type { Ledger, LedgerRow, Scope } from "../../../../lib/dashboard-series-ledger";
import { periodOf, shiftPeriodKey } from "../../../../lib/dashboard-series-period";
import type { Period } from "../../../../lib/dashboard-series-period";
import type { TagBooks } from "../reports/model";
import type { Dimension, Metric } from "./options";

export const UNTAGGED_ID = ":untagged";

export interface Group {
    amount: number;
    /** The top category the group sits in, or the one a merchant spends most in. */
    categoryId: string;
    color: string;
    count: number;
    id: string;
    name: string;
    /** The category's name beside a subcategory. */
    parent: string | null;
}

export interface Flow {
    row: LedgerRow;
    value: number;
}

export function entryFlows(flows: readonly Flow[]): Flow[] {
    const entries = new Map<string, Flow>();
    for (const { row, value } of flows) {
        const entry = entries.get(row.key);
        if (entry === undefined) {
            entries.set(row.key, { row, value });
        } else {
            entry.value += value;
        }
    }
    return [...entries.values()];
}

const signed = (metric: Metric, row: LedgerRow) => (metric === "net" && !row.income ? -row.amount : row.amount);

/**
 * The rows a metric reads, from `from` through `to`: spending, income, or both with spending negative. One per entry,
 * or per part with `split`.
 */
export function flowsOf(
    ledger: Ledger,
    scope: Scope,
    metric: Metric,
    from: string,
    to: string,
    category: string | null,
    split = false
): Flow[] {
    const kinds = metric === "net" ? [false, true] : [metric === "income"];
    const read = split || category !== null ? partsBetween : rowsBetween;
    const rows = kinds
        .flatMap((income) => read(ledger, scope, from, to, income))
        .filter((row) => category === null || row.topId === category);
    return (split ? rows : foldParts(rows)).map((row) => ({ row, value: signed(metric, row) }));
}

const sum = (ledger: Ledger, flows: readonly Flow[]) =>
    total(
        ledger,
        flows.map(({ value }) => ({ amount: value }))
    );

const categoryOf = (ledger: Ledger, id: string) => ledger.categories.get(id) ?? ledger.categories.get(UNCATEGORIZED_ID);

function categoryNames(ledger: Ledger) {
    return new Map(ledger.books.categories.map((row) => [row.localId, row.name]));
}

interface Keyed {
    categoryId: string;
    key: string;
    name: string;
    parent: string | null;
}

type KeyOf = (row: LedgerRow) => Keyed;

export function keyerFor(ledger: Ledger, dimension: Exclude<Dimension, "tag">): KeyOf {
    const names = categoryNames(ledger);
    return (row) => {
        const top = categoryOf(ledger, row.topId);
        if (dimension === "category") {
            return { categoryId: row.topId, key: row.topId, name: top?.name ?? "", parent: null };
        }
        if (dimension === "subcategory") {
            const own = row.categoryId === null ? undefined : names.get(row.categoryId);
            return {
                categoryId: row.topId,
                key: row.categoryId ?? UNCATEGORIZED_ID,
                name: own ?? top?.name ?? "",
                parent: row.parentId === null ? null : (top?.name ?? null),
            };
        }
        const merchant = merchantKey(row.note);
        return {
            categoryId: row.topId,
            key: merchant === "" ? `${UNCATEGORIZED_ID}:${row.topId}` : merchant,
            name: row.note.trim() || top?.name || "",
            parent: null,
        };
    };
}

/** Flows folded into groups, the largest first. A merchant takes the colour of the category it spends most in. */
export function groupFlows(ledger: Ledger, flows: readonly Flow[], keyOf: KeyOf): Group[] {
    const byKey = Map.groupBy(flows, ({ row }) => keyOf(row).key);
    return [...byKey.values()]
        .map((members): Group => {
            const [first] = members;
            const head = first ? keyOf(first.row) : undefined;
            const byCategory = new Map<string, number>();
            for (const { row, value } of members) {
                byCategory.set(row.topId, (byCategory.get(row.topId) ?? 0) + Math.abs(value));
            }
            const lead =
                [...byCategory].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? head?.categoryId ?? UNCATEGORIZED_ID;
            const category = categoryOf(ledger, lead);
            return {
                amount: sum(ledger, members),
                categoryId: lead,
                color: category?.color ?? "",
                count: new Set(members.map(({ row }) => row.key)).size,
                id: head?.key ?? "",
                name: head?.name ?? "",
                parent: head?.parent ?? null,
            };
        })
        .toSorted((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.name.localeCompare(b.name));
}

export interface TagGroup extends Group {
    sortOrder: number;
}

const TINT_RAMP = [100, 62, 34];
const TINT_FLOOR = 20;

/** A tag's own colour, or the app tint stepped down by rank. */
export const tagColor = (color: string | null, rank: number) =>
    color ??
    `color-mix(in oklab, var(--color-app-tint) ${Math.max(TINT_RAMP[rank] ?? TINT_FLOOR, TINT_FLOOR)}%, var(--color-muted))`;

export interface TagSplit {
    byTag: Map<string, Flow[]>;
    /** Rows with no tag. */
    untagged: Flow[];
    groups: TagGroup[];
    tagged: Flow[];
}

/** Flows split by tag. An entry with two tags is in both groups and counted once as tagged. */
export function splitByTag(ledger: Ledger, flows: readonly Flow[], { links, tags }: TagBooks): TagSplit {
    const live = new Set(tags.filter((tag) => tag.deletedAt === null).map((tag) => tag.localId));
    const tagsOf = new Map<string, string[]>();
    for (const { deletedAt, tagId, transactionId } of links) {
        if (deletedAt !== null || !live.has(tagId)) {
            continue;
        }
        const same = tagsOf.get(transactionId);
        if (same) {
            same.push(tagId);
        } else {
            tagsOf.set(transactionId, [tagId]);
        }
    }
    const byTag = new Map<string, Flow[]>();
    const tagged: Flow[] = [];
    const untagged: Flow[] = [];
    for (const flow of flows) {
        const own = tagsOf.get(flow.row.id) ?? [];
        if (own.length === 0) {
            untagged.push(flow);
            continue;
        }
        tagged.push(flow);
        for (const id of new Set(own)) {
            byTag.set(id, [...(byTag.get(id) ?? []), flow]);
        }
    }
    const groups = tags
        .flatMap((tag): TagGroup[] => {
            const members = byTag.get(tag.localId);
            if (!members) {
                return [];
            }
            return [
                {
                    amount: sum(ledger, members),
                    categoryId: UNCATEGORIZED_ID,
                    color: "",
                    count: new Set(members.map(({ row }) => row.key)).size,
                    id: tag.localId,
                    name: tag.name,
                    parent: null,
                    sortOrder: tag.sortOrder,
                },
            ];
        })
        .toSorted((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.sortOrder - b.sortOrder);
    return {
        byTag,
        groups: groups.map((group, rank) => ({
            ...group,
            color: tagColor(tags.find((tag) => tag.localId === group.id)?.color ?? null, rank),
        })),
        tagged,
        untagged,
    };
}

export const firstDayOf = (ledger: Ledger) =>
    ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);

/** The last `count` spans of the selected span's kind, the selected span itself last. */
export function spanColumnsOf(ledger: Pick<Ledger, "firstDayOfMonth">, span: Period, count: number): Period[] {
    return Array.from({ length: count }, (_, index) =>
        index === count - 1 ? span : periodOf(shiftPeriodKey(span.key, index + 1 - count), ledger.firstDayOfMonth)
    );
}

export function priorColumnsOf(ledger: Pick<Ledger, "firstDayOfMonth">, span: Period, count: number): Period[] {
    return Array.from({ length: count }, (_, index) =>
        periodOf(shiftPeriodKey(span.key, -(index + 1)), ledger.firstDayOfMonth)
    );
}

export interface SelectionQuery {
    category: string | null;
    dimension: Dimension;
    metric: Metric;
}

/** One group's entries in a span, read the same way the table groups them. */
export function selectionFlows(
    ledger: Ledger,
    scope: Scope,
    from: string,
    to: string,
    query: SelectionQuery,
    tags: TagBooks,
    selectedId: string
): Flow[] {
    const { category, dimension, metric } = query;
    if (dimension === "tag") {
        const flows = flowsOf(ledger, scope, metric, from, to, category, true);
        const split = splitByTag(ledger, flows, tags);
        return selectedId === UNTAGGED_ID ? split.untagged : (split.byTag.get(selectedId) ?? []);
    }
    const keyOf = keyerFor(ledger, dimension);
    const flows = flowsOf(ledger, scope, metric, from, to, category, dimension !== "merchant");
    return flows.filter(({ row }) => keyOf(row).key === selectedId);
}
