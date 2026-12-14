import { Link } from "@tanstack/react-router";

import { useNumberLocale } from "@/lib/exchange-locale";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";
import { cn } from "@/lib/utils";

import { onwardSearch, Card } from "../parts";

export interface ListRow {
    amount: string;
    categoryId: string | null;
    color: string;
    id: string;
    name: string;
    share: number | null;
    tone: "income" | "plain";
}

interface ListProps {
    active: string | null;
    onActive: (id: string | null) => void;
    rows: readonly ListRow[];
    subtitle: string;
    title: string;
    className?: string;
    /** Room under the last row, for a list that ends its card. */
    padded?: boolean;
}

const ROW =
    "border-app-rule flex min-h-12.5 shrink-0 flex-col justify-center border-t px-5 py-2.25 outline-none first:border-t-0 transition-colors duration-150";
const HOT = "bg-foreground/[0.04]";

function Row({ active, onActive, row }: { active: boolean; onActive: ListProps["onActive"]; row: ListRow }) {
    const share = wholePercentFormat(useNumberLocale());
    const percent = row.share === null ? "" : share(row.share);
    const body = (
        <>
            <span className="text-app-label flex items-center gap-2.5 font-medium">
                <span aria-hidden className="size-2.5 shrink-0 rounded-xs" style={{ background: row.color }} />
                <span className="min-w-0 leading-4.5 [overflow-wrap:anywhere]">{row.name}</span>
                <span
                    className={cn(
                        "dash-figure ml-auto shrink-0 font-medium whitespace-nowrap",
                        row.tone === "income" && "text-app-income"
                    )}
                >
                    {row.amount}
                </span>
                <span className="dash-figure text-muted-foreground text-app-caption min-w-8.5 shrink-0 text-right font-normal">
                    {percent}
                </span>
            </span>
            <span aria-hidden className="bg-app-strong/40 mt-1.75 ml-5 block h-1 overflow-hidden rounded-full">
                <span
                    className="block h-full rounded-full"
                    style={{ background: row.color, width: `${(row.share ?? 0) * 100}%` }}
                />
            </span>
        </>
    );
    const events = {
        onBlur: () => onActive(null),
        onFocus: () => onActive(row.id),
        onPointerEnter: () => onActive(row.id),
        onPointerLeave: () => onActive(null),
    };
    if (row.categoryId === null) {
        return (
            <div className={cn(ROW, active && HOT)} {...events}>
                {body}
            </div>
        );
    }
    return (
        <Link
            viewTransition={viewTransition("push-left")}
            className={cn(ROW, "focus-visible:bg-foreground/[0.04]", active && HOT)}
            search={onwardSearch("/insights/cash-flow", row.categoryId)}
            to="/insights/cash-flow"
            {...events}
        >
            {body}
        </Link>
    );
}

/** One side of the flow as rows with a share bar each. Hovering a row lights the same bar in the chart. */
export function FlowList({ active, className, onActive, padded = false, rows, subtitle, title }: ListProps) {
    return (
        <Card
            action={<span className="text-muted-foreground text-app-label">{subtitle}</span>}
            className={className}
            panelClassName={cn("flex flex-col", padded && "pb-1.5")}
            title={title}
        >
            {rows.map((row) => (
                <Row active={active === row.id} key={row.id} onActive={onActive} row={row} />
            ))}
        </Card>
    );
}
