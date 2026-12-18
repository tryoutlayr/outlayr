import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useSyncExternalStore, useState } from "react";
import type { AnimationEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import { useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { useRowsEnter } from "@/components/dashboard/use-rows-enter";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useNumberLocale } from "@/lib/exchange-locale";
import { wholePercentFormat } from "@/lib/percent-format";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { useDocked } from "../insights/use-wide";
import { GoalPanel } from "./dock";
import { useGoalFlows } from "./flow-context";
import { GoalFlowsProvider } from "./goal-flows";
import {
    NUDGE_PERCENT,
    activeTotals,
    addMonths,
    goalsSummary,
    goalViews,
    lastMonth,
    monthOf,
    nudgePlan,
    riskOrder,
    sharedAccounts,
    standingOf,
} from "./model";
import type { ExcludedGoal, GoalView, GoalsSummary, SharedAccount } from "./model";
import { GoalBar, GoalMenu, ReachedBadge, StandingBadge, useGoalMoney } from "./parts";
import { goalFor } from "./search";
import type { GoalsSearch, SetGoalsSearch } from "./search";

const PERCENT = 100;
const GRID =
    "grid grid-cols-[1.62fr_1.48fr_1fr_1fr_1.3fr_1.12fr_36px] items-center gap-x-4 @max-[56rem]:grid-cols-[1.45fr_1.36fr_1fr_1.2fr_36px] @max-[56rem]:[&>*:nth-child(4)]:hidden @max-[56rem]:[&>*:nth-child(6)]:hidden";
const ROW =
    "app-goal-row group relative border-t border-app-rule transition-colors duration-150 hover:bg-app-hover active:bg-app-fill data-selected:bg-app-tint/6 data-selected:hover:bg-app-tint/6";
const PHONE_ROW =
    "app-goal-row relative border-t border-app-rule pt-2 pb-3 transition-colors duration-150 hover:bg-app-hover active:bg-app-fill data-selected:bg-app-tint/6 data-selected:hover:bg-app-tint/6";

/** Back to the row that opened the panel, or the list itself when a direct link has no row to start from. */
function openerOf(id: string | null) {
    const target =
        id === null ? null : document.querySelector<HTMLElement>(`[data-recurring-opener="${CSS.escape(id)}"]`);
    return target ?? document.querySelector<HTMLElement>("[data-goals-list]");
}

const subscribeOnline = (listener: () => void) => {
    window.addEventListener("online", listener);
    window.addEventListener("offline", listener);
    return () => {
        window.removeEventListener("online", listener);
        window.removeEventListener("offline", listener);
    };
};

const useOnline = () =>
    useSyncExternalStore(
        subscribeOnline,
        () => navigator.onLine,
        () => true
    );

function useGoalsModel() {
    const { ledger, overview } = useDashboard();
    const views = goalViews(ledger, accountRows(ledger, overview));
    const summary = goalsSummary(ledger, views);
    const active = riskOrder(summary.active);
    return {
        active,
        last: lastMonth(ledger),
        reached: summary.reached,
        summary,
    };
}

function KpiLine({ children, value }: { children: ReactNode; value?: ReactNode }) {
    return (
        <div className="text-app-label max-sm:border-app-rule flex min-h-[58px] items-center justify-between gap-3 max-sm:min-h-10 max-sm:border-b max-sm:py-2">
            <span className="min-w-0 wrap-anywhere">{children}</span>
            {value === undefined ? null : <span className="dash-figure shrink-0 font-medium">{value}</span>}
        </div>
    );
}

function KpiCell({ index, label, value }: { index: number; label: ReactNode; value: ReactNode }) {
    return (
        <div
            className={cn(
                "flex min-w-0 flex-1 flex-col",
                index > 0 && "border-app-rule border-l pl-6.5 @max-[35rem]:pl-3",
                index < 2 && "pe-4 @max-[35rem]:pe-2"
            )}
        >
            <span className="text-app-label text-muted-foreground truncate font-medium">{label}</span>
            <span className="dash-figure text-app-figure @max-[35rem]:text-app-compact mt-1.5 block overflow-x-auto leading-[1.3] font-[550] tracking-tight whitespace-nowrap tabular-nums">
                {value}
            </span>
        </div>
    );
}

function Kpis({ phone, summary }: { phone: boolean; summary: GoalsSummary }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const percent = wholePercentFormat(useNumberLocale());
    const totals = activeTotals(ledger, summary.active);
    const share =
        totals.saved !== null && totals.target !== null && totals.target > 0 ? totals.saved / totals.target : null;
    const savedLabel =
        share === null ? copy.columns.saved.value : copy.kpi.savedWithShare({ percent: percent(share) }).value;
    const savedValue = totals.saved === null ? "–" : <RollingMoney currency={ledger.currency} value={totals.saved} />;
    const toGoValue = <RollingMoney currency={ledger.currency} value={summary.toGo} />;
    const monthlyValue = <RollingMoney currency={ledger.currency} value={summary.monthly} />;
    if (phone) {
        return (
            <dl className="border-app-rule border-b">
                <div className="border-app-rule flex min-h-9.5 items-center justify-between gap-3 border-b py-2">
                    <dt className="text-app-label text-muted-foreground">{savedLabel}</dt>
                    <dd className="dash-figure text-app-label font-medium">{savedValue}</dd>
                </div>
                <div className="border-app-rule flex min-h-9.5 items-center justify-between gap-3 border-b py-2">
                    <dt className="text-app-label text-muted-foreground">{copy.kpi.toGo}</dt>
                    <dd className="dash-figure text-app-label font-medium">{toGoValue}</dd>
                </div>
                <div className="flex min-h-9.5 items-center justify-between gap-3 py-2">
                    <dt className="text-app-label text-muted-foreground">{copy.panel.neededAMonth}</dt>
                    <dd className="dash-figure text-app-label font-medium">{monthlyValue}</dd>
                </div>
            </dl>
        );
    }
    return (
        <div className="border-app-rule flex border-b py-5.5">
            <KpiCell index={0} label={savedLabel} value={savedValue} />
            <KpiCell index={1} label={copy.kpi.toGo} value={toGoValue} />
            <KpiCell index={2} label={copy.panel.neededAMonth} value={monthlyValue} />
        </div>
    );
}

function ExcludedLine({ active, excluded }: { active: number; excluded: readonly ExcludedGoal[] }) {
    const copy = useIntlayer("dashboard-goals");
    const included = active - excluded.length;
    const sentences = excluded.map((goal) => {
        const args = { currency: goal.currency, name: goal.name };
        return /^[AEIO]/i.test(goal.currency) ? copy.totals.needsRateAn(args).value : copy.totals.needsRate(args).value;
    });
    return (
        <KpiLine>
            {copy.totals.included({ included: String(included), total: String(active) }).value} {sentences.join(" ")}
        </KpiLine>
    );
}

function sharedLine(groups: readonly SharedAccount[], copy: ReturnType<typeof useIntlayer<"dashboard-goals">>) {
    const sentences = groups.map((group) => {
        const [first, second] = group.views;
        if (group.views.length === 2) {
            return copy.shared.two({
                account: group.account.name,
                first: first?.name ?? "",
                second: second?.name ?? "",
            }).value;
        }
        return copy.shared.many({ account: group.account.name, count: String(group.views.length) }).value;
    });
    if (groups.some((group) => group.views.length > 2)) {
        sentences.push(copy.shared.countOnce.value);
    }
    return sentences.join(" ");
}

function ActiveHeading({
    active,
    groups,
    phone,
}: {
    active: readonly GoalView[];
    groups: readonly SharedAccount[];
    phone: boolean;
}) {
    const copy = useIntlayer("dashboard-goals");
    const line = sharedLine(groups, copy);
    return (
        <div className="flex min-h-[58px] items-center justify-between gap-3">
            <h2 className="text-app-compact shrink-0 font-[550] tracking-tight">{copy.sections.active}</h2>
            {!phone && line !== "" ? (
                <span className="text-muted-foreground text-app-label min-w-0 flex-1 truncate text-center">{line}</span>
            ) : null}
            <span className="dash-figure text-muted-foreground text-app-label shrink-0 font-normal">
                {phone ? active.length : copy.sections.goalCount({ count: active.length }).value}
            </span>
        </div>
    );
}

function ReachedHeading({ count, expanded, onToggle }: { count: number; expanded: boolean; onToggle: () => void }) {
    const copy = useIntlayer("dashboard-goals");
    return (
        <button
            aria-expanded={expanded}
            className="text-app-label hover:bg-app-hover flex min-h-[52px] w-full items-center gap-1.5 px-2.5 text-start font-[550] transition-colors"
            onClick={onToggle}
            type="button"
        >
            <span
                aria-hidden
                className="text-muted-foreground inline-flex size-6.5 shrink-0 items-center justify-center"
            >
                <Glyph icon={expanded ? ArrowDown01Icon : ArrowRight01Icon} size={16} />
            </span>
            {copy.sections.reached}
            <span className="dash-figure text-muted-foreground text-app-label font-normal">{count}</span>
        </button>
    );
}

function LedgerHeader({ hidden = false }: { hidden?: boolean }) {
    const copy = useIntlayer("dashboard-goals");
    const { filters } = useIntlayer("dashboard");
    const head = [
        copy.columns.goal,
        copy.columns.savedPace,
        copy.columns.saved,
        copy.columns.target,
        copy.columns.standing,
        copy.columns.due,
    ];
    return (
        <thead className={hidden ? "sr-only" : "block"}>
            <tr className={cn(GRID, "text-muted-foreground text-app-caption h-8.5 px-2.5")}>
                {head.map((label, index) => (
                    <th
                        className={cn("min-w-0 truncate text-start font-normal", index >= 2 && "text-end")}
                        key={index}
                        scope="col"
                    >
                        {label}
                    </th>
                ))}
                <th scope="col">
                    <span className="sr-only">{filters.more}</span>
                </th>
            </tr>
        </thead>
    );
}

function GoalRow({ onOpen, selected, view }: { onOpen: () => void; selected: boolean; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const percent = wholePercentFormat(useNumberLocale());
    const { reached } = view.progress;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const due = view.targetDay === null ? null : date.full(view.targetDay);
    return (
        <tr
            data-selected={selected || undefined}
            className={cn(GRID, ROW, "text-app-label min-h-0 grid-rows-[minmax(4.5rem,auto)] overflow-hidden px-2.5")}
        >
            <th scope="row" className="min-w-0 text-start font-normal" aria-label={view.name}>
                <button
                    aria-current={selected ? "true" : undefined}
                    className="flex w-full min-w-0 flex-col gap-0.5 text-start outline-none after:absolute after:inset-0"
                    data-recurring-opener={view.id}
                    onClick={onOpen}
                    type="button"
                >
                    <b className="text-app-body block font-[550] wrap-anywhere whitespace-normal">{view.name}</b>
                    <small className="text-muted-foreground text-app-caption block truncate">{view.account.name}</small>
                </button>
            </th>
            <td className="min-w-0">
                {view.comparable ? (
                    <div className="grid grid-cols-[minmax(0,1fr)_36px] items-center gap-3">
                        <GoalBar
                            currency={ledger.currency}
                            even={even}
                            expected={expected}
                            reached={reached}
                            value={view.progress.fraction}
                        />
                        <span className="dash-figure text-muted-foreground text-app-caption text-end">
                            {percent(view.progress.fraction)}
                        </span>
                    </div>
                ) : (
                    <span>{copy.pace.noRate}</span>
                )}
            </td>
            <td className="dash-figure text-end whitespace-nowrap">
                <RollingMoney currency={view.savedCurrency} value={view.saved} />
            </td>
            <td className="dash-figure text-end whitespace-nowrap">
                <RollingMoney currency={view.targetCurrency} value={view.target} />
            </td>
            <td className="flex min-w-0 justify-end text-end">
                {reached ? (
                    <ReachedBadge />
                ) : (
                    <StandingBadge standing={standingOf(view)} undated={view.targetDay === null} />
                )}
            </td>
            <td className="text-end whitespace-nowrap">
                {due === null ? (
                    <span className="text-muted-foreground text-app-caption">{copy.panel.noDate}</span>
                ) : (
                    <span className="dash-figure">{due}</span>
                )}
            </td>
            <td className="relative z-10 flex justify-end">
                <GoalMenu view={view} />
            </td>
        </tr>
    );
}

function PhoneGoalRow({ onOpen, selected, view }: { onOpen: () => void; selected: boolean; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const { reached } = view.progress;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const due = view.targetDay === null ? null : date.full(view.targetDay);
    return (
        <div data-selected={selected || undefined} className={PHONE_ROW}>
            <div className="flex items-center justify-between gap-2">
                <button
                    aria-current={selected ? "true" : undefined}
                    className="flex min-w-0 flex-1 items-center py-2 text-start outline-none after:absolute after:inset-0"
                    data-recurring-opener={view.id}
                    onClick={onOpen}
                    type="button"
                >
                    <b className="text-app-body min-w-0 flex-1 font-[550] wrap-anywhere">{view.name}</b>
                </button>
                <div className="relative z-10 flex shrink-0">
                    <GoalMenu view={view} />
                </div>
            </div>
            <div className="text-app-label flex items-center justify-between gap-3">
                <span className="dash-figure min-w-0 truncate">
                    {format(view.saved, view.savedCurrency)}
                    {view.comparable ? (
                        <> {copy.detail.ofTarget({ amount: format(view.target, view.targetCurrency) })}</>
                    ) : null}
                </span>
                <span className="dash-figure shrink-0">
                    {view.comparable ? percent(view.progress.fraction) : copy.pace.noRate}
                </span>
            </div>
            {view.comparable ? (
                <div className="mt-2">
                    <GoalBar
                        currency={ledger.currency}
                        even={even}
                        expected={expected}
                        reached={reached}
                        value={view.progress.fraction}
                    />
                </div>
            ) : null}
            <div className="mt-2.5 flex items-center justify-between gap-3">
                <span className="text-app-caption">
                    {reached ? (
                        <ReachedBadge />
                    ) : (
                        <StandingBadge standing={standingOf(view)} undated={view.targetDay === null} />
                    )}
                </span>
                <span className="dash-figure text-muted-foreground text-app-caption whitespace-nowrap">
                    {due ?? copy.panel.noDate}
                </span>
            </div>
        </div>
    );
}

// Keep only the departing rows in their old slots. Totals, selection and Undo always use the live ledger.
function useLedgerRows(active: GoalView[], reached: GoalView[], showReached: boolean) {
    const [previous, setPrevious] = useState({ active, reached });
    const current = new Map([...active, ...reached].map((view) => [view.id, view]));
    const moving = new Set(
        previous.active.filter((view) => current.get(view.id)?.progress.reached).map((view) => view.id)
    );
    const leaving = new Set<string>();
    const retain = (next: GoalView[], before: GoalView[]) => {
        const result = [...next];
        for (const [index, view] of before.entries()) {
            const live = current.get(view.id);
            if (!live) {
                leaving.add(view.id);
                result.splice(index, 0, view);
            } else if (moving.has(view.id)) {
                result.splice(index, 0, live);
            }
        }
        return result;
    };
    const shownActive = retain(active, previous.active);
    const shownReached = retain(
        reached.filter((view) => !moving.has(view.id)),
        showReached ? previous.reached : []
    );
    const settle = () => setPrevious({ active, reached });
    if (
        moving.size === 0 &&
        leaving.size === 0 &&
        (active.some((v, i) => v.id !== previous.active[i]?.id) ||
            reached.some((v, i) => v.id !== previous.reached[i]?.id) ||
            previous.reached.length !== reached.length)
    ) {
        settle();
    }
    return { active: shownActive, reached: shownReached, leaving, moving, settle };
}

function GoalLedger({
    groups,
    onOpen,
    onToggle,
    phone,
    selected,
    shared,
    showReached,
}: {
    groups: ReturnType<typeof useLedgerRows>;
    onOpen: (view: GoalView) => void;
    onToggle: () => void;
    phone: boolean;
    selected: GoalView | null;
    shared: readonly SharedAccount[];
    showReached: boolean;
}) {
    const copy = useIntlayer("dashboard-goals");
    const rowsEnter = useRowsEnter();
    const { active, reached, leaving, moving, settle } = groups;
    const row = (view: GoalView) => {
        const props = {
            "data-goal-exit": leaving.has(view.id) || undefined,
            "data-goal-reached": moving.has(view.id) || undefined,
            inert: leaving.has(view.id),
            onAnimationEnd: (event: AnimationEvent<HTMLElement>) => {
                if (event.animationName === "goal-row-exit") {
                    const openers = [
                        ...document.querySelectorAll<HTMLElement>("[data-goals-list] [data-recurring-opener]"),
                    ];
                    const index = openers.findIndex((button) => button.dataset.recurringOpener === view.id);
                    if (
                        document.activeElement === document.body ||
                        event.currentTarget.contains(document.activeElement)
                    ) {
                        (
                            openers[index + 1] ??
                            openers[index - 1] ??
                            document.querySelector<HTMLElement>("[data-goal-new]")
                        )?.focus();
                    }
                    settle();
                } else if (moving.has(view.id) && event.animationName === "app-badge-tick") {
                    settle();
                }
            },
        };
        const rowProps = { onOpen: () => onOpen(view), selected: selected?.id === view.id, view };
        return phone ? (
            <div key={view.id} {...props}>
                <div>
                    <PhoneGoalRow {...rowProps} />
                </div>
            </div>
        ) : (
            <tbody className="block" key={view.id} {...props}>
                <GoalRow {...rowProps} />
            </tbody>
        );
    };
    return (
        <div className="@container min-w-0" data-goals-list tabIndex={-1} {...rowsEnter}>
            {active.length > 0 ? (
                <>
                    <ActiveHeading active={active} groups={shared} phone={phone} />
                    {phone ? (
                        active.map(row)
                    ) : (
                        <table className="block w-full" aria-label={copy.sections.active.value}>
                            <LedgerHeader />
                            {active.map(row)}
                        </table>
                    )}
                </>
            ) : null}
            {reached.length > 0 ? (
                <div className={cn("min-w-0", active.length > 0 && "border-app-rule border-t")}>
                    <ReachedHeading count={reached.length} expanded={showReached} onToggle={onToggle} />
                    {showReached &&
                        (phone ? (
                            reached.map(row)
                        ) : (
                            <table className="block w-full" aria-label={copy.sections.reached.value}>
                                <LedgerHeader hidden={active.length > 0} />
                                {reached.map(row)}
                            </table>
                        ))}
                </div>
            ) : null}
        </div>
    );
}

function NewGoal({ variant = "default" }: { variant?: "default" | "outline" }) {
    const { newGoal } = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    return (
        <Button className="max-sm:min-h-11" data-goal-new onClick={() => open({ kind: "create" })} variant={variant}>
            <Glyph icon={Add01Icon} size={16} />
            {newGoal}
        </Button>
    );
}

function Pair({ label, value }: { label: ReactNode; value: ReactNode }) {
    return (
        <div className="text-app-body border-app-rule flex min-h-[54px] items-center justify-between gap-3 border-b">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 text-end">{value}</span>
        </div>
    );
}

function YearBars() {
    const { ledger } = useDashboard();
    const monthYear = useMonthYear();
    const start = addMonths(monthOf(ledger.today), 1);
    const end = addMonths(start, 11);
    return (
        <>
            <div aria-hidden className="border-app-rule mt-9 flex h-45 items-end gap-[9px] border-b">
                {Array.from({ length: 12 }, (_, index) => (
                    <i
                        className={cn(
                            "min-w-0 flex-1 rounded-t-[3px]",
                            index === 11 ? "bg-app-ink" : "bg-muted-foreground"
                        )}
                        key={index}
                        style={{ height: `${((index + 1) / 12) * PERCENT}%` }}
                    />
                ))}
            </div>
            <div className="dash-figure text-muted-foreground text-app-label mt-2 flex justify-between">
                <span>{monthYear(`${start}-15`)}</span>
                <span>{monthYear(`${end}-15`)}</span>
            </div>
        </>
    );
}

function EmptyGoals({ kept, month }: { kept: number; month: string }) {
    const { ledger } = useDashboard();
    const { empty, sections } = useIntlayer("dashboard-goals");
    const date = useDateFormat();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const nudge = nudgePlan(kept, decimalsFor(ledger.currency));
    const suggest = kept > 0 && nudge.monthly > 0;
    const monthName = date.month(month);
    return (
        <div className="mx-auto mt-8 grid w-full max-w-[860px] grid-cols-1 gap-8 sm:mt-[88px] sm:grid-cols-[240px_minmax(0,1fr)] sm:gap-11">
            <div className="min-w-0">
                <div className="flex min-h-[58px] items-center justify-between gap-3">
                    <h2 className="text-app-heading font-[550] tracking-tight">{sections.active}</h2>
                    <span className="dash-figure text-muted-foreground text-app-label font-normal">0</span>
                </div>
                <NewGoal />
                <div className="border-app-rule mt-5 border-t">
                    <div className="flex min-h-[58px] items-center justify-between gap-3">
                        <h2 className="text-app-heading font-[550] tracking-tight">{sections.reached}</h2>
                        <span className="dash-figure text-muted-foreground text-app-label font-normal">0</span>
                    </div>
                </div>
            </div>
            <section className="border-app-rule min-w-0 border-t pt-6 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-[42px]">
                {suggest ? (
                    <>
                        <div className="flex min-h-[58px] items-center">
                            <h2 className="text-app-figure font-[550] tracking-tight">{empty.setAside}</h2>
                        </div>
                        <div>
                            <Pair label={empty.keptIn({ month: monthName })} value={format(kept, ledger.currency)} />
                            <Pair
                                label={empty.couldGo({ percent: percent(NUDGE_PERCENT / PERCENT) })}
                                value={empty.putAway({ amount: format(nudge.monthly, ledger.currency) })}
                            />
                            <Pair label={empty.inYear} value={format(nudge.year, ledger.currency)} />
                        </div>
                        <YearBars />
                    </>
                ) : (
                    <>
                        <div className="flex min-h-[58px] items-center">
                            <h2 className="text-app-figure font-[550] tracking-tight">{empty.title}</h2>
                        </div>
                        <Pair label={empty.keptIn({ month: monthName })} value={format(kept, ledger.currency)} />

                        <p className="text-muted-foreground text-app-label mt-3">{empty.line}</p>
                    </>
                )}
            </section>
        </div>
    );
}

export function GoalsListSkeleton() {
    const { loadingLabel } = useIntlayer("dashboard");
    const copy = useIntlayer("dashboard-goals");
    const phone = useViewport({ below: 40 });
    return (
        <main aria-busy aria-label={loadingLabel.value} className="@container min-h-dvh min-w-0 px-4 pb-6 sm:px-6">
            <div className="flex min-h-dvh min-w-0 flex-col">
                <div className="border-b">
                    <PageBar title={copy.title} />
                </div>
                {phone ? (
                    <>
                        <div className="border-app-rule border-b py-2">
                            {[0, 1, 2].map((row) => (
                                <div
                                    className="border-app-rule flex min-h-9.5 items-center justify-between border-b py-2 last:border-b-0"
                                    key={row}
                                >
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-24" />
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-20" />
                                </div>
                            ))}
                        </div>
                        <div className="flex min-h-[58px] items-center">
                            <h2 className="text-app-heading font-[550] tracking-tight">{copy.sections.active}</h2>
                        </div>
                        {[0, 1, 2, 3].map((row) => (
                            <div aria-hidden className="border-app-rule space-y-2 border-t py-3" key={row}>
                                <div className="flex items-center justify-between gap-3">
                                    <Skeleton className="bg-app-fill rounded-app-xs h-4 w-32" />
                                    <Skeleton className="bg-app-fill rounded-app-sm size-6" />
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-40" />
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-8" />
                                </div>
                                <Skeleton className="bg-app-fill h-1.5 w-full rounded-full" />
                                <div className="flex items-center justify-between gap-3">
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3 w-24" />
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3 w-16" />
                                </div>
                            </div>
                        ))}
                    </>
                ) : (
                    <>
                        <div className="border-app-rule grid grid-cols-3 gap-11 border-b py-8">
                            {[0, 1, 2].map((cell) => (
                                <div className="min-w-0" key={cell}>
                                    <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-[90px]" />
                                    <Skeleton className="bg-app-fill rounded-app-xs mt-2.5 h-[29px] w-[156px] max-w-full" />
                                </div>
                            ))}
                        </div>
                        <div className="flex min-h-[58px] items-center">
                            <h2 className="text-app-heading font-[550] tracking-tight">{copy.sections.active}</h2>
                        </div>
                        <table className="block w-full" aria-hidden>
                            <LedgerHeader />
                        </table>
                        {[0, 1, 2, 3, 4].map((row) => (
                            <div aria-hidden className={cn(GRID, "border-app-rule min-h-18 border-t px-2.5")} key={row}>
                                {Array.from({ length: 7 }, (_, cell) => (
                                    <div className={cn("min-w-0", cell === 6 && "flex justify-end")} key={cell}>
                                        <Skeleton
                                            className={cn(
                                                "bg-app-fill rounded-app-xs h-3.5",
                                                cell === 6 ? "w-5" : "w-[76%]"
                                            )}
                                        />
                                    </div>
                                ))}
                            </div>
                        ))}
                    </>
                )}
            </div>
        </main>
    );
}

export function GoalsLoadError({ onRetry }: { onRetry?: () => void } = {}) {
    const copy = useIntlayer("dashboard-goals");
    const retry =
        onRetry ??
        (() => {
            window.location.reload();
        });
    return (
        <main className="@container min-h-dvh min-w-0 px-4 pb-6 sm:px-6">
            <div className="flex min-h-dvh min-w-0 flex-col">
                <div className="border-b">
                    <PageBar title={copy.title} />
                </div>
                <div className="mx-auto mt-20 w-full max-w-[500px]">
                    <Empty className="mt-6 gap-3 border-0 p-0">
                        <EmptyHeader className="gap-2">
                            <EmptyTitle className="text-app-heading font-semibold tracking-tight">
                                {copy.errors.load}
                            </EmptyTitle>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button onClick={retry} variant="outline">
                                {copy.errors.retry}
                            </Button>
                        </EmptyContent>
                    </Empty>
                </div>
            </div>
        </main>
    );
}

function GoalsBody({ search, setSearch }: { search: GoalsSearch; setSearch: SetGoalsSearch }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const phone = useViewport({ below: 40 });
    const online = useOnline();
    const docked = useDocked();
    const [expanded, setExpanded] = useState<boolean | null>(null);
    const [step, setStep] = useState<{ dir: "next" | "prev"; id: string } | undefined>(undefined);
    const model = useGoalsModel();
    const { active, last, reached, summary } = model;
    const all = [...active, ...reached];
    const selected = goalFor(all, search.goal);
    const shared = sharedAccounts(all);

    const showReached = (expanded ?? active.length === 0) || selected?.progress.reached === true;
    const groups = useLedgerRows(active, reached, showReached);
    const empty = groups.active.length + groups.reached.length === 0;
    const rows = showReached ? all : active;
    const index = selected === null ? -1 : rows.findIndex((view) => view.id === selected.id);

    // A goal deleted while open leaves its id in the URL; clear it so the next visit starts from the list.
    useOnChange([selected?.id], () => {
        if (search.goal !== undefined && goalFor(all, search.goal) === null) {
            setStep(undefined);
            setSearch({ goal: null }, { replace: true });
        }
    });

    const openRow = (view: GoalView) => {
        setStep(undefined);
        setSearch({ goal: view.id });
    };
    const stepPanel = (by: 1 | -1) => {
        if (rows.length < 2 || index === -1) {
            return;
        }
        const next = rows[(index + by + rows.length) % rows.length];
        if (next === undefined) {
            return;
        }
        // Leaving a reached goal opened by link would otherwise hide its group and drop it from the steps.
        if (selected?.progress.reached) {
            setExpanded(true);
        }
        setStep({ dir: by === 1 ? "next" : "prev", id: next.id });
        setSearch({ goal: next.id }, { replace: true });
    };
    const closePanel = () => {
        if (selected?.progress.reached) {
            setExpanded(true);
        }
        setStep(undefined);
        setSearch({ goal: null });
        // The sheet holds the page inert until it unmounts, so it returns focus itself; the dock is already clear.
        if (docked) {
            openerOf(selected?.id ?? null)?.focus();
        }
    };
    const toggleReached = () => {
        if (showReached && selected?.progress.reached === true) {
            setSearch({ goal: null });
        }
        setExpanded(!showReached);
    };
    const position = index === -1 ? null : copy.panel.position({ at: String(index + 1), total: String(rows.length) });
    return (
        <main className="app-goals app-page-in flex min-h-dvh min-w-0 items-start gap-4.5 px-4 pb-6 sm:px-6">
            <div className="@container flex min-h-dvh min-w-0 flex-1 flex-col">
                <div className="border-b">
                    <PageBar title={copy.title}>
                        {empty ? null : <NewGoal variant={selected === null ? "default" : "outline"} />}
                    </PageBar>
                </div>
                {online ? null : (
                    <KpiLine>
                        <span>{copy.offline}</span>
                    </KpiLine>
                )}
                {empty ? (
                    <EmptyGoals kept={last.kept} month={last.month} />
                ) : (
                    <>
                        {active.length > 0 ? <Kpis phone={phone} summary={summary} /> : null}
                        {last.income <= 0 ? (
                            <KpiLine value={<RollingMoney currency={ledger.currency} value={last.income} />}>
                                {copy.kpi.incomeMonth({ month: date.month(last.month) }).value}
                            </KpiLine>
                        ) : null}
                        {active.length > 0 && summary.excluded.length > 0 ? (
                            <ExcludedLine active={active.length} excluded={summary.excluded} />
                        ) : null}
                        <GoalLedger
                            groups={groups}
                            phone={phone}
                            onOpen={openRow}
                            onToggle={toggleReached}
                            selected={selected}
                            shared={shared}
                            showReached={showReached}
                        />
                    </>
                )}
            </div>
            {empty ? null : (
                <GoalPanel
                    docked={docked}
                    onClose={closePanel}
                    onStep={index !== -1 && rows.length > 1 ? stepPanel : null}
                    openerOf={openerOf}
                    position={position}
                    row={selected}
                    step={step !== undefined && step.id === selected?.id ? step.dir : undefined}
                />
            )}
        </main>
    );
}

export function GoalsScreen({ search, setSearch }: { search: GoalsSearch; setSearch: SetGoalsSearch }) {
    return (
        <GoalFlowsProvider>
            <GoalsBody search={search} setSearch={setSearch} />
        </GoalFlowsProvider>
    );
}
