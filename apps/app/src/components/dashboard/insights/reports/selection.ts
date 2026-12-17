import { foldParts } from "@/lib/dashboard-series-ledger";

import type { Report, ReportRow } from "./model";

export type ReportSelection = { columnKey: string | null } & (
    | { kind: "total" }
    | { kind: "other" }
    | { kind: "row"; rowId: string }
);

export function selectionOf(row: ReportRow, columnKey: string | null, total = false): ReportSelection {
    if (total) {
        return { columnKey, kind: "total" };
    }
    return row.label.special === "other"
        ? { columnKey, kind: "other" }
        : { columnKey, kind: "row", rowId: row.label.id };
}

export function matches(selection: ReportSelection | null, target: ReportSelection) {
    return (
        selection?.columnKey === target.columnKey &&
        selection.kind === target.kind &&
        (selection.kind !== "row" || (target.kind === "row" && target.rowId === selection.rowId))
    );
}

export function selectedRow(report: Report, selection: ReportSelection) {
    if (selection.kind === "total") {
        return report.totals;
    }
    return report.rows.find((row) => matches(selection, selectionOf(row, selection.columnKey))) ?? null;
}

/** Filter the exact contributions used to build the report before reuniting split purchases. */
export function entriesOf(report: Report, selection: ReportSelection) {
    const shown = new Set(report.rows.filter((row) => row.label.special !== "other").map((row) => row.label.id));
    const column =
        selection.columnKey === null ? null : report.columns.findIndex((each) => each.key === selection.columnKey);
    const picked = report.sources.filter((source) => {
        if (column !== null && source.column !== column) {
            return false;
        }
        switch (selection.kind) {
            case "total": {
                return true;
            }
            case "other": {
                return source.keys.some((key) => !shown.has(key));
            }
            default: {
                return source.keys.includes(selection.rowId);
            }
        }
    });
    return foldParts(picked.map((source) => source.row)).toSorted((a, b) => b.at - a.at);
}
