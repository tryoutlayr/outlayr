import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { kpis, priorNetWorth } from "@/lib/dashboard-series";
import { round } from "@/lib/dashboard-series-ledger";
import { netWorthPoints } from "@/lib/dashboard-series-net-worth";
import { isCustomKey, rangeKeyOf, rangeKindOf } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { daysBetween } from "@/lib/ledger";
import { LedgerSettingsContext, useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { EveryDayTrigger } from "./every-day-trigger";
import { usePaceNames, usePeriodTitle, useRangeTitle } from "./format";
import { categorySpend } from "./model";

function toneOf(delta: number, good: "down" | "up") {
    if (delta > 0 === (good === "up")) {
        return "text-app-income";
    }
    return "text-app-spend";
}

const PERCENT = 100;

function PercentChange({ delta, good, points = false }: { delta: number; good: "down" | "up"; points?: boolean }) {
    const { kpi } = useIntlayer("dashboard-home");
    const numberLocale = useNumberLocale();
    const format = new Intl.NumberFormat(numberLocale, {
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
        style: points ? "decimal" : "percent",
    });
    const label = points
        ? kpi.points({ points: format.format(Math.abs(delta) * PERCENT) })
        : format.format(Math.abs(delta));
    if (delta === 0) {
        return <span className="dash-figure text-app-muted text-app-caption font-medium">{label}</span>;
    }
    const rises = delta > 0;
    return (
        <span
            className={cn(
                "dash-figure text-app-caption inline-flex items-center gap-0.5 font-medium",
                toneOf(delta, good)
            )}
        >
            <span className="sr-only">{rises ? "+" : "-"}</span>
            <HugeiconsIcon icon={rises ? ArrowUp01Icon : ArrowDown01Icon} size={12} strokeWidth={2.2} />
            {label}
        </span>
    );
}

function MoneyChange({ amount, currency }: { amount: number; currency: string }) {
    const { money } = useDisplayFormat();
    if (amount === 0) {
        return (
            <span className="dash-figure text-app-muted text-app-caption font-medium">
                {money(amount, currency, "always")}
            </span>
        );
    }
    return (
        <span
            className={cn(
                "dash-figure text-app-caption font-medium",
                amount > 0 ? "text-app-income" : "text-app-spend"
            )}
        >
            {money(amount, currency, "always")}
        </span>
    );
}

function VersusMetric({ change, label, value }: { change: ReactNode; label: ReactNode; value: ReactNode }) {
    return (
        <span className="grid grid-cols-[auto_auto] justify-start gap-x-1.5 @4xl:inline-flex @4xl:items-baseline">
            <span className="text-app-muted text-app-label order-1">{label}</span>
            <span className="dash-figure text-app-ink text-app-label order-3 col-span-2 @4xl:order-2 @4xl:col-span-1">
                {value}
            </span>
            <span className="order-2 inline-flex items-center @4xl:order-3">{change}</span>
        </span>
    );
}

export function VersusStrip() {
    const numberLocale = useNumberLocale();
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const names = usePaceNames();
    const copy = useIntlayer("dashboard-home");
    const { money } = useDisplayFormat();
    const scope = { accounts: filters.accounts };
    const figures = kpis(ledger, filters.range, scope);
    const picked =
        filters.categories.length > 0 ? categorySpend(ledger, filters.range, scope, filters.categories) : null;
    const spentNow = picked ?? figures.spent;
    const netBefore = priorNetWorth(ledger, filters.range, scope);
    const netChange = round(ledger, figures.netWorth.value - netBefore);
    const shown = (value: number) => money(value, ledger.currency);
    const versus = copy.kpi.versus({ range: names.previous.long });
    return (
        <section className="border-app-rule flex min-w-0 flex-col gap-3 border-t pt-5 @4xl:flex-row @4xl:flex-wrap @4xl:items-center @4xl:gap-x-5 @4xl:gap-y-2">
            <span className="dash-figure text-app-ink text-app-label">{versus}</span>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4 @4xl:flex @4xl:flex-wrap @4xl:items-baseline @4xl:gap-x-5 @4xl:gap-y-2">
                <VersusMetric
                    change={spentNow.delta === null ? null : <PercentChange delta={spentNow.delta} good="down" />}
                    label={copy.kpi.spent}
                    value={shown(spentNow.prior)}
                />
                {incomeTracking ? (
                    <>
                        <VersusMetric
                            change={
                                figures.income.delta === null ? null : (
                                    <PercentChange delta={figures.income.delta} good="up" />
                                )
                            }
                            label={copy.kpi.income}
                            value={shown(figures.income.prior)}
                        />
                        {picked ? (
                            <VersusMetric
                                change={<PercentChange delta={picked.shareChange} good="down" points />}
                                label={copy.kpi.ofSpending}
                                value={(picked.share - picked.shareChange).toLocaleString(numberLocale, {
                                    style: "percent",
                                })}
                            />
                        ) : (
                            <VersusMetric
                                change={
                                    figures.kept.delta === null ? null : (
                                        <PercentChange delta={figures.kept.delta} good="up" />
                                    )
                                }
                                label={copy.kpi.kept}
                                value={shown(figures.kept.prior)}
                            />
                        )}
                    </>
                ) : null}
                <VersusMetric
                    change={<MoneyChange amount={netChange} currency={ledger.currency} />}
                    label={copy.kpi.netWorth}
                    value={shown(netBefore)}
                />
            </div>
            <div className="hidden @4xl:ms-auto @4xl:block">
                <EveryDayTrigger />
            </div>
        </section>
    );
}

export function HomeHero({ quiet }: { quiet: boolean }) {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const copy = useIntlayer("dashboard-home");
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const scope = { accounts: filters.accounts };
    const figures = kpis(ledger, filters.range, scope);
    const picked =
        filters.categories.length > 0 ? categorySpend(ledger, filters.range, scope, filters.categories) : null;
    const spent = picked ? picked.value : figures.spent.value;
    const through = filters.range.to < ledger.today ? filters.range.to : ledger.today;
    const elapsed = daysBetween(filters.range.from, through) + 1;
    const shown = (value: number) => money(value, ledger.currency);
    const perDay = round(ledger, elapsed > 0 ? spent / elapsed : 0);
    const percent = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0, style: "percent" });
    const quietNet = quiet ? (netWorthPoints(ledger, scope, [ledger.now])[0]?.net ?? 0) : null;
    const netWorth = quietNet ?? figures.netWorth.value;
    const kind = rangeKindOf(filters.range.key);
    const custom = isCustomKey(filters.range.key);
    const currentMonth = filters.range.key === filters.currentKey;
    const currentYear = kind === "year" && filters.range.key === rangeKeyOf(filters.currentKey, "year");
    const currentQuarter = kind === "quarter" && filters.range.key === rangeKeyOf(filters.currentKey, "quarter");
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey)(filters.period);
    const rangeTitle = useRangeTitle()(filters.range);
    const hasIncome = incomeTracking && figures.income.value > 0;
    const incomeNode = <span className="dash-figure text-app-ink">{shown(figures.income.value)}</span>;
    let sentence: ReactNode;
    if (custom) {
        sentence = hasIncome ? copy.hero.ofSpentInRange({ income: incomeNode }) : copy.hero.spentInRange;
    } else if (kind === null) {
        if (currentMonth) {
            sentence = hasIncome ? copy.hero.ofSpentThisMonth({ income: incomeNode }) : copy.hero.spentThisMonth;
        } else {
            sentence = hasIncome
                ? copy.hero.ofSpentInPeriod({ income: incomeNode, period: periodTitle })
                : copy.hero.spentInPeriod({ period: periodTitle });
        }
    } else if (kind === "quarter") {
        if (currentQuarter) {
            sentence = hasIncome ? copy.hero.ofSpentThisQuarter({ income: incomeNode }) : copy.hero.spentThisQuarter;
        } else {
            sentence = hasIncome
                ? copy.hero.ofSpentInPeriod({ income: incomeNode, period: rangeTitle })
                : copy.hero.spentInPeriod({ period: rangeTitle });
        }
    } else if (currentYear) {
        sentence = hasIncome ? copy.hero.ofSpentThisYear({ income: incomeNode }) : copy.hero.spentThisYear;
    } else {
        sentence = hasIncome
            ? copy.hero.ofSpentInPeriod({ income: incomeNode, period: rangeTitle })
            : copy.hero.spentInPeriod({ period: rangeTitle });
    }
    return (
        <div className="flex min-w-0 flex-col gap-2.5">
            <div className="flex min-w-0 flex-col items-start gap-1 @4xl:flex-row @4xl:flex-wrap @4xl:items-baseline @4xl:gap-x-3">
                <span className="app-home-figure-in font-figures text-app-statement-sm @4xl:text-app-statement text-app-trace max-w-full wrap-anywhere tabular-nums">
                    {shown(spent)}
                </span>
                <p className="text-app-compact @4xl:text-app-hero text-app-ink wrap-anywhere">{sentence}</p>
            </div>
            <div className="text-app-label @4xl:text-app-body text-app-muted flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span>
                    <span className="dash-figure text-app-ink">{shown(perDay)}</span>
                    <span className="text-app-trace">{copy.hero.perDay}</span>
                </span>
                {incomeTracking ? (
                    <>
                        <span aria-hidden>·</span>
                        {picked ? (
                            <span>
                                <span className="dash-figure text-app-ink">{percent.format(picked.share)}</span>{" "}
                                <span className="text-app-trace">{copy.hero.ofSpending}</span>
                            </span>
                        ) : (
                            <span>
                                <span className="dash-figure text-app-ink">{shown(figures.kept.value)}</span>{" "}
                                <span className="text-app-kept">{copy.hero.keptLabel}</span>
                                {figures.kept.share === null ? null : (
                                    <>
                                        {" "}
                                        <span className="dash-figure text-app-muted">
                                            ({percent.format(figures.kept.share)})
                                        </span>
                                    </>
                                )}
                            </span>
                        )}
                    </>
                ) : null}
                <span aria-hidden>·</span>
                <span>
                    <span className="dash-figure text-app-ink">{shown(netWorth)}</span>{" "}
                    <span className="text-app-worth">{quiet ? copy.hero.netWorthNow : copy.hero.netWorthLabel}</span>
                </span>
            </div>
        </div>
    );
}
