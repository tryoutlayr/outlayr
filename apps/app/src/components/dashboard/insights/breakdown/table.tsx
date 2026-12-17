import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Period } from "@/lib/dashboard-series-period";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { TransactionsLinkSearch } from "../flow/links";
import type { Metric } from "./options";
import type { SubRow } from "./ranks";

const HEAD = "text-muted-foreground text-app-label h-9 font-medium whitespace-nowrap";
const CELL = "border-app-rule text-app-label h-12";

function toneClass(value: number, metric: Metric) {
    if (value === 0) {
        return "text-muted-foreground";
    }
    const good = metric === "spent" ? value < 0 : value > 0;
    return good ? "text-app-income" : "text-app-spend";
}

export interface SubcategoryTableProps {
    colorOf: (row: SubRow, index: number) => string;
    columns: readonly Period[];
    formatDelta: (value: number) => string;
    formatMonth: (period: Period) => string;
    formatValue: (value: number) => string;
    transactions: TransactionsLinkSearch | null;
    metric: Metric;
    name: string;
    rows: readonly SubRow[];
}

export function SubcategoryTable({
    colorOf,
    columns,
    formatDelta,
    formatMonth,
    formatValue,
    transactions,
    metric,
    name,
    rows,
}: SubcategoryTableProps) {
    const copy = useIntlayer("dashboard-insights-breakdown");
    if (rows.length === 0) {
        return null;
    }
    // A top-level filter would also include every child of the selected category.
    const parents = new Set(rows.filter((row) => row.id !== row.categoryId).map((row) => row.categoryId));
    return (
        <section className="mt-4 min-w-0">
            <div className="flex min-h-11 items-center gap-3">
                <h3 className="text-app-title min-w-0 font-semibold">{copy.table.inside({ name })}</h3>
            </div>
            <Table aria-label={copy.table.aria({ name }).value}>
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className={cn(HEAD, "bg-app-page sticky left-0 z-10 px-0")}>
                            {copy.by.subcategory}
                        </TableHead>
                        {columns.map((column) => (
                            <TableHead className={cn(HEAD, "px-2 text-right")} key={column.key}>
                                {formatMonth(column)}
                            </TableHead>
                        ))}
                        <TableHead className={cn(HEAD, "hidden px-2 text-right sm:table-cell")}>
                            {copy.table.versus}
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row, index) => {
                        const color = colorOf(row, index);
                        const { versus } = row;
                        return (
                            <TableRow className="hover:bg-transparent" key={row.id}>
                                <TableCell className={cn(CELL, "bg-app-page sticky left-0 z-10 max-w-56 px-0")}>
                                    <span className="text-app-ink inline-flex min-w-0 items-center gap-2">
                                        <span
                                            aria-hidden
                                            className="size-2.5 shrink-0 rounded-full"
                                            style={{ background: color }}
                                        />
                                        {transactions === null || row.id !== row.categoryId || parents.has(row.id) ? (
                                            <span className="truncate font-medium">{row.name}</span>
                                        ) : (
                                            <Link
                                                className="focus-visible:ring-ring rounded-app-xs truncate font-medium outline-none hover:underline focus-visible:ring-2"
                                                search={{ ...transactions, category: row.categoryId }}
                                                to="/transactions"
                                                viewTransition={viewTransition("push-left")}
                                            >
                                                {row.name}
                                            </Link>
                                        )}
                                    </span>
                                </TableCell>
                                {columns.map((column, columnIndex) => {
                                    const value = row.values[columnIndex] ?? null;
                                    return (
                                        <TableCell className={cn(CELL, "px-2 text-right")} key={column.key}>
                                            {value === null ? (
                                                <span className="text-muted-foreground">-</span>
                                            ) : (
                                                <span className="dash-figure">{formatValue(value)}</span>
                                            )}
                                        </TableCell>
                                    );
                                })}
                                <TableCell className={cn(CELL, "hidden px-2 text-right sm:table-cell")}>
                                    {versus === null ? (
                                        <span className="text-muted-foreground">-</span>
                                    ) : (
                                        <span className={cn("dash-figure", toneClass(versus, metric))}>
                                            {formatDelta(versus)}
                                        </span>
                                    )}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </section>
    );
}
