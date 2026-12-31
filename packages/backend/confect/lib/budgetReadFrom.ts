import { carryWindows } from "@outlayr/money/budget-rollover";
import { advanceBudgetWindow } from "@outlayr/money/budget-window";
import { fromWall, utcDayStart, wall, wallStart } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";

interface BudgetWindowRow {
    readonly dateCreated: number | null;
    readonly deletedAt: number | null;
    readonly rollover: boolean;
    readonly startDate: number | null;
    readonly type: number;
}

export function budgetReadFrom(
    budgets: readonly (BudgetWindowRow & { readonly categoryId: string | null })[],
    main: BudgetWindowRow | null,
    offsetAt: OffsetAt,
    now: number
) {
    const wallNow = wall(now, offsetAt(now));
    let earliest: number | null = null;
    const rows = [
        ...budgets.filter((row) => row.deletedAt === null && row.categoryId !== null),
        ...(main === null ? [] : [main]),
    ];
    for (const row of rows) {
        const window = advanceBudgetWindow(
            row.startDate === null ? wallNow : wallStart(row.startDate, offsetAt),
            row.type,
            wallNow,
            true
        );
        const start = fromWall(window.start.getTime(), offsetAt);
        // The carry sums the whole oldest window that overlaps the anchor, so the read starts there.
        const oldest = row.rollover
            ? carryWindows({
                  anchor: row.dateCreated === null ? window.start : wall(row.dateCreated, offsetAt(row.dateCreated)),
                  current: window,
                  type: row.type,
                  wall: true,
              }).windows.at(-1)
            : undefined;
        const floor = oldest === undefined ? start : fromWall(oldest.start.getTime(), offsetAt);
        earliest = earliest === null ? floor : Math.min(earliest, floor);
    }
    // Valuation converts a UTC day as one sum, so the read starts at that day's midnight.
    return earliest === null ? null : utcDayStart(earliest);
}
