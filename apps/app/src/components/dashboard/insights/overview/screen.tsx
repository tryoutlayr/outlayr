import ArrowDownLeft01Icon from "@hugeicons/core-free-icons/ArrowDownLeft01Icon";
import Calendar01Icon from "@hugeicons/core-free-icons/Calendar01Icon";
import PiggyBankIcon from "@hugeicons/core-free-icons/PiggyBankIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { useEventListener } from "@outlayr/shared/lifecycle";
import { AreaChart } from "panelui-web/area-chart";
import { useContext, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { spokenRow } from "@/lib/chart-speech";
import { categoryBudgets, kpis } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import { categorySpend } from "@/lib/dashboard-series-insights";
import { rowsBetween } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodKindOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import { daysBetween } from "@/lib/ledger";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

import { usualSpend } from "../answers";
import { InsightsBar, PeriodControls } from "../bar";
import { useInsightsFormat } from "../format";
import { Card, Change, Flat, MeasureStrip, Note } from "../parts";
import type { Measure } from "../parts";
import { useInsightsDocked } from "../use-wide";
import { WhereAndLimits } from "./below";
import { findingsOf } from "./findings";
import { paceOf, subscriptionsOf } from "./model";
import { FindingPanel } from "./panel";
import { FindingsList, visibleFindings } from "./rows";
import type { FindingFilter } from "./rows";
import { SampleOverview } from "./sample";

function useOverviewModel() {
    const { filters, ledger, overview } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const { accounts, span } = filters;
    const scope = { accounts };
    const kind = periodKindOf(span.key) ?? "month";
    const pace = paceOf(ledger, span, scope);
    const usual = usualSpend(ledger, span, scope);
    const budgets =
        accounts.length === 0 && kind === "month" ? categoryBudgets(ledger, span) : new Map<string, CategoryBudget>();
    const subscriptions = subscriptionsOf(ledger, overview.upcoming);
    const report = findingsOf({
        budgets,
        incomeTracking,
        ledger,
        pace,
        period: span,
        scope,
        subscriptions,
        usual,
    });
    return {
        budgets,
        closed: span.to < ledger.today,
        days: daysBetween(span.from, pace.through) + 1,
        entries: rowsBetween(ledger, scope, span.from, pace.through, false).length,
        figures: kpis(ledger, span, scope),
        first: ledger.rows.reduce((day, row) => (row.day < day ? row.day : day), ledger.today),
        kind,
        pace,
        prior: periodOf(shiftPeriodKey(span.key, -1), ledger.firstDayOfMonth),
        report,
        spend: categorySpend(ledger, span, scope),
        subscriptions,
        usual,
    };
}

type OverviewModel = ReturnType<typeof useOverviewModel>;

function useMeasures(model: OverviewModel, ledger: Ledger): Measure[] {
    const { kpi } = useIntlayer("dashboard-insights-overview");
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const fmt = useInsightsFormat(ledger);
    const { days, entries, figures, first, kind, prior } = model;
    const versus = <Note>{kpi.versus({ period: fmt.spanShort(prior) })}</Note>;
    const opening = first > prior.to ? <Note>{kpi.first[kind]}</Note> : null;
    const against = (delta: number | null, goodDirection: "down" | "up") => ({
        change: delta === null ? undefined : <Change delta={delta} goodDirection={goodDirection} />,
        compare: delta === null ? opening : versus,
    });
    const amount = (value: number) => <RollingMoney currency={ledger.currency} value={value} />;
    const spent = {
        ...against(figures.spent.delta, "down"),
        gauge:
            model.pace.usualByNow !== null && model.pace.usualByNow > 0
                ? model.pace.spent / model.pace.usualByNow
                : null,
        icon: Wallet01Icon,
        label: kpi.spent,
        tone: "spend" as const,
        value: amount(figures.spent.value),
    };
    const byDay = {
        compare: <Note>{entries === 1 ? kpi.entry : kpi.entries({ count: String(entries) })}</Note>,
        icon: Calendar01Icon,
        label: kpi.byDay,
        value: amount(figures.spent.value / days),
    };
    if (!incomeTracking) {
        return [spent, byDay];
    }
    return [
        spent,
        byDay,
        {
            ...against(figures.income.delta, "up"),
            icon: ArrowDownLeft01Icon,
            label: kpi.income,
            tone: "income" as const,
            value: amount(figures.income.value),
        },
        {
            compare:
                figures.kept.share === null ? null : (
                    <>
                        <Flat>{fmt.share(figures.kept.share)}</Flat>
                        <Note>{kpi.ofIncome}</Note>
                    </>
                ),
            gauge: figures.kept.share,
            icon: PiggyBankIcon,
            label: kpi.kept,
            tone: "kept" as const,
            value: amount(figures.kept.value),
        },
    ];
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

function useFindingKeys(active: boolean, onClose: () => void, onStep: (by: 1 | -1) => void) {
    useEventListener(
        (listener) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event: KeyboardEvent) => {
            if (
                !active ||
                event.defaultPrevented ||
                event.isComposing ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey
            ) {
                return;
            }
            if (
                event.target instanceof Element &&
                event.target.closest("input, textarea, select, [contenteditable=true]")
            ) {
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            } else if (event.key === "j" || event.key === "k") {
                event.preventDefault();
                onStep(event.key === "j" ? 1 : -1);
            }
        }
    );
}

function SpendingPace({ pace }: Pick<OverviewModel, "pace">) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const { findings, kpi, panel } = useIntlayer("dashboard-insights-overview");
    const labels = { spent: kpi.spent.value, usual: panel.usual.value };
    const title = findings.filters.spending;
    return (
        <Card title={title} panelClassName="px-4 pb-3">
            <AreaChart
                animationDuration={0}
                aspectRatio={3}
                curve="linear"
                data={pace.points}
                domainDuration={0}
                label={title.value}
                labelForDatum={(_datum, index) => {
                    const point = pace.points[index];
                    return point
                        ? spokenRow(fmt.date(point.day), [
                              [labels.spent, point.spent === null ? null : fmt.amount(point.spent)],
                              [labels.usual, point.usual === null ? null : fmt.amount(point.usual)],
                          ])
                        : "";
                }}
                xDataKey="day"
            >
                <AreaChart.Grid rows={3} />
                <AreaChart.Area color="chart-1" dataKey="spent" fillOpacity={0.1} strokeWidth={2} />
                {pace.usualByNow === null ? null : <AreaChart.Line color="chart-2" dashArray="5 4" dataKey="usual" />}
                <AreaChart.XAxis format={(point) => fmt.date(String(point.day))} ticks={5} />
                <AreaChart.YAxis format={fmt.axis} ticks={3} />
                <AreaChart.Tooltip
                    className="app-tip"
                    formatValue={fmt.amount}
                    formatX={(point) => fmt.date(String(point.day))}
                    labels={labels}
                />
                <AreaChart.Legend labels={labels} />
            </AreaChart>
        </Card>
    );
}

interface OverviewProps {
    finding: string | null;
    setFinding?: (id: string | null) => void;
}

function Overview({ finding, setFinding }: OverviewProps) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview");
    const model = useOverviewModel();
    const docked = useInsightsDocked();
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    const [filter, setFilter] = useState<FindingFilter>("findings");
    const shownIn = (each: FindingFilter) => visibleFindings(model.report.findings, model.report.pace, each);
    const view = shownIn(filter);
    const selected = finding === null ? null : (model.report.findings.find((each) => each.id === finding) ?? null);
    // Findings steps through all of them: on a quiet period its rows leave out Held steady, shown as a table instead.
    const stepList =
        view.active === "findings" || !view.shown.some((each) => each.id === selected?.id)
            ? model.report.findings
            : view.shown;
    const strip = useMeasures(model, ledger);
    const historyLine = model.usual === null ? copy.history[model.kind].value : null;
    const pick = (id: string) => {
        setStepDir(undefined);
        setFinding?.(id);
    };
    const close = () => {
        setStepDir(undefined);
        setFinding?.(null);
    };
    const step = (by: 1 | -1) => {
        if (selected === null) {
            return;
        }
        const index = stepList.findIndex((each) => each.id === selected.id);
        const next = stepList[clamp(index + by, 0, stepList.length - 1)];
        if (next === undefined || next.id === selected.id) {
            return;
        }
        setStepDir(by === 1 ? "next" : "prev");
        setFinding?.(next.id);
    };
    useFindingKeys(selected !== null, close, step);
    return (
        <div className="flex min-w-0 items-start gap-4">
            <div className="@container flex min-w-0 flex-1 flex-col">
                <InsightsBar>
                    <PeriodControls />
                </InsightsBar>
                <div className="mt-4">
                    <MeasureStrip measures={strip} />
                </div>
                <div className="mt-4 grid min-w-0 grid-cols-1 items-start gap-4 @[940px]:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                    <div className="flex min-w-0 flex-col gap-4">
                        <SpendingPace pace={model.pace} />
                        <FindingsList
                            filter={filter}
                            findings={model.report.findings}
                            historyLine={historyLine}
                            onFilter={(next) => {
                                setFilter(next);
                                const still = shownIn(next).shown;
                                if (selected !== null && !still.some((each) => each.id === selected.id)) {
                                    close();
                                }
                            }}
                            onPick={pick}
                            quiet={model.report.pace}
                            selectedId={selected?.id ?? null}
                        />
                    </div>
                    <WhereAndLimits budgets={model.budgets} spend={model.spend} usual={model.usual} />
                </div>
            </div>
            <FindingPanel
                budgets={model.budgets}
                docked={docked}
                finding={selected}
                findings={stepList}
                onClose={close}
                onStep={step}
                step={stepDir}
                usual={model.usual}
            />
        </div>
    );
}

interface OverviewScreenProps {
    finding?: string | null;
    setFinding?: (id: string | null) => void;
}

export function OverviewScreen({ finding = null, setFinding }: OverviewScreenProps) {
    const { ledger } = useDashboard();
    return ledger.rows.length === 0 ? <SampleOverview /> : <Overview finding={finding} setFinding={setFinding} />;
}
