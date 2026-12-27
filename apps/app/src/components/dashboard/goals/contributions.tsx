import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { Contribution, GoalView } from "./model";
import { useGoalMoney } from "./parts";
import { SectionHead } from "./shared";

const RECENT_ROWS = 6;

export function ContributionHistory({
    className,
    mode,
    rows,
    view,
}: {
    className?: string;
    mode: "wide" | "compact";
    rows: readonly Contribution[];
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const date = useDateFormat();
    const format = useGoalMoney();
    const { currency } = view.account;
    const compact = mode === "compact";
    const shown = compact ? rows.slice(0, RECENT_ROWS) : rows;
    const total = rows.reduce((sum, row) => sum + row.added, 0);
    const cell = cn("px-1.5 py-0 align-middle", compact ? "text-app-caption h-8" : "text-app-label h-[39px]");
    return (
        <section className={cn("min-w-0", className)}>
            <SectionHead
                right={
                    rows.length > 0 ? (
                        <span className="text-app-label dash-figure font-medium">{format(total, currency)}</span>
                    ) : undefined
                }
                title={copy.contributions.title}
            />
            {rows.length === 0 ? (
                <p className="text-muted-foreground text-app-label py-2.5" data-flow="none">
                    {copy.contributions.noDeposits({ date: date.full(view.startDay) })}
                </p>
            ) : (
                <div data-flow="list">
                    <Table className="max-sm:[&_td]:text-app-caption sm:table-fixed max-sm:[&_td]:px-1 max-sm:[&_th]:px-1">
                        <colgroup>
                            {compact ? (
                                <>
                                    <col style={{ width: "34%" }} />
                                    <col style={{ width: "33%" }} />
                                    <col style={{ width: "33%" }} />
                                </>
                            ) : (
                                <>
                                    <col style={{ width: "17%" }} />
                                    <col style={{ width: "37%" }} />
                                    <col style={{ width: "23%" }} />
                                    <col style={{ width: "23%" }} />
                                </>
                            )}
                        </colgroup>
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="text-app-caption text-muted-foreground h-8 px-1.5 font-normal">
                                    {copy.columns.date}
                                </TableHead>
                                {compact ? null : (
                                    <TableHead className="text-app-caption text-muted-foreground h-8 px-1.5 font-normal">
                                        {copy.columns.from}
                                    </TableHead>
                                )}
                                <TableHead className="text-app-caption text-muted-foreground h-8 px-1.5 text-right font-normal">
                                    {copy.columns.added}
                                </TableHead>
                                <TableHead className="text-app-caption text-muted-foreground h-8 px-1.5 text-right font-normal">
                                    {copy.columns.balance}
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {shown.map((row) => (
                                <TableRow className="hover:bg-transparent" data-flow={row.id} key={row.id}>
                                    <TableCell className={cn(cell, "dash-figure whitespace-nowrap")}>
                                        {date.day(row.day)}
                                    </TableCell>
                                    {compact ? null : (
                                        <TableCell
                                            className={cn(cell, "min-w-0 truncate max-sm:max-w-24")}
                                            title={row.from}
                                        >
                                            {row.from}
                                        </TableCell>
                                    )}
                                    <TableCell className={cn(cell, "dash-figure text-right whitespace-nowrap")}>
                                        {format(row.added, currency, "always")}
                                    </TableCell>
                                    <TableCell className={cn(cell, "dash-figure text-right whitespace-nowrap")}>
                                        {format(row.balance, currency)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}
        </section>
    );
}
