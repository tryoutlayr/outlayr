import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { change } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import { NEUTRAL_COLOR } from "@/lib/dashboard-series-ledger";
import { viewTransition } from "@/lib/motion";

import type { Usual } from "../answers";
import { useInsightsFormat } from "../format";
import { Card, Change, FIGURE, OnwardButton, onwardSearch, Swatch } from "../parts";

const PERCENT = 100;
const SHOWN_CATEGORIES = 6;
const TRACK_ROOM = 1.08;

interface WhereRow {
    color: string;
    id: string;
    label: string;
    value: number;
    delta: number | null;
    before: number;
}

const percentOf = (value: number) => `${Math.round(value * PERCENT)}%`;

function WhereRows({ rows, total }: { rows: readonly WhereRow[]; total: number }) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const shown = rows.slice(0, SHOWN_CATEGORIES);
    return (
        <ul className="m-0 list-none p-0">
            {shown.map((row) => (
                <li className="border-app-rule border-t first:border-t-0" key={row.id}>
                    <Link
                        className="hover:bg-app-hover flex min-w-0 items-start gap-2.5 px-4 py-2.5"
                        search={onwardSearch("/insights/breakdown", row.id)}
                        to="/insights/breakdown"
                        viewTransition={viewTransition("push-left")}
                    >
                        <span className="pt-1.5">
                            <Swatch color={row.color} />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-baseline gap-2">
                                <span className="text-app-label min-w-0 font-medium [overflow-wrap:anywhere]">
                                    {row.label}
                                </span>
                                <span className={`${FIGURE} text-app-label ml-auto shrink-0 font-medium`}>
                                    {fmt.amount(row.value)}
                                </span>
                            </span>
                            <span className="text-muted-foreground text-app-caption mt-0.5 flex min-w-0 items-center gap-2">
                                <span className={`${FIGURE} shrink-0`}>
                                    {percentOf(total > 0 ? row.value / total : 0)}
                                </span>
                                <Change delta={row.delta} goodDirection="down" />
                            </span>
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

function WhereCard({ rows }: { rows: readonly WhereRow[] }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").where;
    const fmt = useInsightsFormat(ledger);
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    if (rows.length === 0) {
        return null;
    }
    return (
        <Card
            action={
                <span className={`${FIGURE} text-app-label font-medium whitespace-nowrap`}>{fmt.amount(total)}</span>
            }
            footer={<OnwardButton to="/insights/breakdown">{copy.breakdown}</OnwardButton>}
            panelClassName="pb-1"
            title={copy.title}
        >
            <WhereRows rows={rows} total={total} />
        </Card>
    );
}

function LimitTrack({ color, limit, spent }: { color: string; limit: number; spent: number }) {
    const max = Math.max(spent, limit, 1) * TRACK_ROOM;
    const fill = Math.min(spent / max, 1);
    const tick = Math.min(limit / max, 1);
    return (
        <span aria-hidden className="bg-app-strong/40 relative block h-1.5 w-full overflow-hidden rounded-full">
            <span
                className="app-segment-in absolute inset-y-0 left-0 rounded-full"
                style={{ background: spent > limit ? "var(--color-destructive)" : color, width: `${fill * PERCENT}%` }}
            />
            <span
                className="bg-foreground absolute inset-y-0 w-0.5"
                style={{ left: `calc(${tick * PERCENT}% - 1px)` }}
            />
        </span>
    );
}

function LimitsCard({ budgets }: { budgets: ReadonlyMap<string, CategoryBudget> }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").limits;
    const fmt = useInsightsFormat(ledger);
    const categoryName = useCategoryName();
    const rows = [...budgets]
        .filter(([id, budget]) => ledger.budgetTargets.has(id) && budget.effectiveLimit > 0)
        .map(([id, budget]) => {
            const target = ledger.budgetTargets.get(id);
            return {
                color: target?.color ?? NEUTRAL_COLOR,
                id,
                label: target ? categoryName(target) : "",
                budget,
            };
        })
        .toSorted((a, b) => b.budget.spent / b.budget.effectiveLimit - a.budget.spent / a.budget.effectiveLimit);
    const onTrack = rows.filter(({ budget }) => budget.remaining >= 0).length;
    if (rows.length === 0) {
        return null;
    }
    return (
        <Card
            action={
                <span className="text-muted-foreground text-app-caption whitespace-nowrap">
                    {copy.onTrack({ on: String(onTrack), total: String(rows.length) })}
                </span>
            }
            panelClassName="pb-2"
            title={copy.title}
        >
            <div className="flex flex-col gap-2.5 px-4">
                {rows.map(({ budget, color, id, label }) => (
                    <div className="min-w-0" key={id}>
                        <div className="flex min-w-0 items-baseline gap-2">
                            <Swatch color={color} />
                            <span className="text-app-label min-w-0 [overflow-wrap:anywhere]">{label}</span>
                            <span
                                className={`${FIGURE} text-app-caption ml-auto shrink-0 whitespace-nowrap ${budget.remaining < 0 ? "text-destructive" : "text-muted-foreground"}`}
                            >
                                {fmt.amount(budget.spent)} / {fmt.whole(budget.effectiveLimit)}
                            </span>
                        </div>
                        <div className="mt-1">
                            <LimitTrack color={color} limit={budget.effectiveLimit} spent={budget.spent} />
                        </div>
                    </div>
                ))}
            </div>
        </Card>
    );
}

function ChangeCard({ row }: { row: WhereRow }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").change;
    const fmt = useInsightsFormat(ledger);
    return (
        <Card title={copy.title}>
            <div className="px-4 pb-3.5">
                <div className="flex min-w-0 items-center gap-2">
                    <Swatch color={row.color} />
                    <span className="text-app-title min-w-0 font-semibold [overflow-wrap:anywhere]">{row.label}</span>
                    <span className="ml-auto shrink-0">
                        <Change delta={row.delta} goodDirection="down" />
                    </span>
                </div>
                <p className="text-muted-foreground text-app-label mt-1.5 leading-5">
                    {copy.line({
                        now: fmt.amount(row.value),
                        usual: fmt.amount(row.before),
                    })}
                </p>
            </div>
        </Card>
    );
}

interface WhereAndLimitsProps {
    budgets: ReadonlyMap<string, CategoryBudget>;
    spend: readonly { color: string; id: string; label: string; value: number }[];
    usual: Usual | null;
}

/** The side answers: the categories that took the money, the biggest move and how each limit stands. */
export function WhereAndLimits({ budgets, spend, usual }: WhereAndLimitsProps) {
    const categoryName = useCategoryName();
    const rows = spend.map((row) => {
        const before = usual?.byCategory.get(row.id) ?? 0;
        return {
            ...row,
            before,
            delta: before > 0 ? change(row.value, before) : null,
            label: categoryName({ id: row.id, name: row.label }),
        };
    });
    const biggest = rows.reduce<WhereRow | null>(
        (best, row) => (Math.abs(row.delta ?? 0) > Math.abs(best?.delta ?? 0) ? row : best),
        null
    );
    return (
        <div className="flex min-w-0 flex-col gap-4">
            {biggest ? <ChangeCard row={biggest} /> : null}
            <WhereCard rows={rows} />
            <LimitsCard budgets={budgets} />
        </div>
    );
}
