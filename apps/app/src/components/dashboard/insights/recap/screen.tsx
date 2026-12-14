import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown02Icon from "@hugeicons/core-free-icons/ArrowDown02Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import CalendarCheck01Icon from "@hugeicons/core-free-icons/CalendarCheck01Icon";
import GaugeIcon from "@hugeicons/core-free-icons/GaugeIcon";
import Share01Icon from "@hugeicons/core-free-icons/Share01Icon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { useLoaderData } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { useState } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Empty } from "@/components/dashboard/home/empty";
import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { lastClosedPeriodKey, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { paywallPrices } from "@/lib/paywall-prices";

import { InsightsBar } from "../bar";
import { useInsightsFormat } from "../format";
import { Card, MeasureStrip, Pill, toneOf } from "../parts";
import type { Measure } from "../parts";
import { BudgetsButton, CAUGHT_ICONS, Caught, DailySpending, DaysLogged, Movers, WhereItWent } from "./cards";
import type { CaughtLine, RecapFormat } from "./cards";
import { proCostIfWorth, recapOf } from "./model";
import { RecapOfferFooter } from "./offer-footer";
import { ShareDialog } from "./share";

const PERCENT = 100;
const MONDAY_2024 = "2024-01-01";
const DAY_MS = 86_400_000;

function useClosedMonth() {
    const { filters, ledger, setFilters } = useDashboard();
    const latest = lastClosedPeriodKey(ledger.today, ledger.firstDayOfMonth);
    const key = filters.period.key < filters.currentKey ? filters.period.key : latest;
    const month = filters.period.key === key ? filters.period : periodOf(key, ledger.firstDayOfMonth);
    const earliest = ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);
    const step = (steps: number) => setFilters({ period: shiftPeriodKey(key, steps) });
    return { atEnd: key >= latest, atStart: month.from <= earliest, month, step };
}

type Copy = ReturnType<typeof useIntlayer<"dashboard-insights-recap">>;

function daysFoot(copy: Copy, empty: boolean, missing: number) {
    if (empty) {
        return copy.kpi.nothingYet;
    }
    if (missing === 0) {
        return copy.kpi.allDays;
    }
    if (missing === 1) {
        return copy.kpi.oneDayMissing;
    }
    return copy.kpi.daysMissing({ count: missing });
}

function WholePill({ delta, label }: { delta: number; label: string }) {
    return <Pill tone={toneOf(Math.round(delta * PERCENT), "down")}>{label}</Pill>;
}

function useFormat(): RecapFormat {
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const fmt = useInsightsFormat(ledger);
    const name = useCategoryName();
    const weekday = new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "narrow" });
    return {
        amount: fmt.whole,
        categoryName: (row) => name({ id: row.id, name: row.name }),
        share: fmt.share,
        shareNumber: fmt.shareNumber,
        signed: fmt.signedWhole,
        weekday: (day) => weekday.format(new Date(Date.parse(MONDAY_2024) + (day - 1) * DAY_MS)),
    };
}

function MonthControls({ month, onShare, empty }: { empty: boolean; month: Period; onShare: () => void }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-recap");
    const stepper = useClosedMonth();
    const fmt = useInsightsFormat(ledger);
    return (
        <>
            <div className="flex items-center gap-2">
                <Button
                    aria-label={copy.month.previous.value}
                    disabled={stepper.atStart}
                    onClick={() => stepper.step(-1)}
                    size="icon-sm"
                    variant="outline"
                >
                    <Glyph icon={ArrowLeft01Icon} size={16} />
                </Button>
                <span className="dash-figure text-app-label font-medium whitespace-nowrap">{fmt.spanName(month)}</span>
                <Button
                    aria-label={copy.month.next.value}
                    disabled={stepper.atEnd}
                    onClick={() => stepper.step(1)}
                    size="icon-sm"
                    variant="outline"
                >
                    <Glyph icon={ArrowRight01Icon} size={16} />
                </Button>
            </div>
            <Button className="ml-2" disabled={empty} onClick={onShare}>
                <Glyph icon={Share01Icon} size={16} />
                {copy.share({ month: fmt.spanShort(month) })}
            </Button>
        </>
    );
}

export function RecapScreen({ offer = false }: { offer?: boolean }) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-recap");
    const { locale } = useLocale();
    const { country } = useLoaderData({ from: "__root__" });
    const { open } = useAccountFlows();
    const [sharing, setSharing] = useState(false);
    const { month } = useClosedMonth();
    const format = useFormat();
    const fmt = useInsightsFormat(ledger);
    const recap = recapOf(ledger, { accounts: filters.accounts }, month);
    const prior = periodOf(shiftPeriodKey(month.key, -1), ledger.firstDayOfMonth);
    const priorName = fmt.spanShort(prior);
    const versus = copy.kpi.versus({ month: priorName }).value;
    const empty = recap.entries === 0;
    const { savings } = recap;
    const missing = recap.days.length - recap.days.filter((day) => day.logged).length;
    const logged = recap.days.length - missing;
    const perMonth = paywallPrices(country, locale).pro.figures.annualPerMonth;
    const proCost = proCostIfWorth(
        savings.kept,
        { amount: Math.round(perMonth.amount * 100) / 100, currency: perMonth.currency },
        ledger.currency
    );
    const topCategory = savings.drop;

    const figures: Measure[] = [
        {
            change:
                empty || recap.spentChange === null ? undefined : (
                    <WholePill delta={recap.spentChange} label={fmt.signedShare(recap.spentChange)} />
                ),
            compare: versus,
            gauge: recap.priorSpent > 0 ? recap.spent / recap.priorSpent : null,
            icon: Wallet01Icon,
            label: copy.kpi.spent,
            tone: empty ? "muted" : "spend",
            value: fmt.whole(recap.spent),
        },
        {
            compare: daysFoot(copy, empty, missing),
            gauge: recap.days.length === 0 ? null : logged / recap.days.length,
            icon: CalendarCheck01Icon,
            label: copy.kpi.days,
            tone: empty ? "muted" : undefined,
            value: copy.kpi.daysOf({ logged: String(logged), total: String(recap.days.length) }),
        },
        {
            compare:
                savings.budgetsTotal === 0
                    ? copy.kpi.noBudgets
                    : copy.kpi.budgetsKept({
                          kept: String(savings.budgetsKept),
                          total: String(savings.budgetsTotal),
                      }),
            gauge: savings.budgetsTotal === 0 ? null : savings.budgetsKept / savings.budgetsTotal,
            icon: GaugeIcon,
            label: copy.kpi.under,
            tone: savings.underBudgets > 0 ? "income" : "muted",
            value: fmt.whole(savings.underBudgets),
        },
        {
            compare: topCategory ? copy.kpi.average({ amount: fmt.whole(topCategory.average) }) : copy.kpi.noAverage,
            icon: ArrowDown02Icon,
            label: topCategory ? copy.kpi.below({ name: topCategory.name }) : copy.kpi.belowPlain,
            tone: topCategory ? undefined : "muted",
            value: fmt.whole(topCategory?.amount ?? 0),
        },
    ];

    const lines: CaughtLine[] = [
        ...(savings.underBudgets > 0
            ? [
                  {
                      icon: CAUGHT_ICONS.under,
                      key: "under",
                      line: copy.caught.underLine({
                          kept: String(savings.budgetsKept),
                          names: savings.keptNames.join(", "),
                          total: String(savings.budgetsTotal),
                      }).value,
                      title: copy.caught.under,
                      value: fmt.whole(savings.underBudgets),
                  },
              ]
            : []),
        ...(topCategory
            ? [
                  {
                      icon: CAUGHT_ICONS.below,
                      key: "below",
                      line: copy.caught.belowLine({ amount: fmt.whole(topCategory.average) }).value,
                      title: `${copy.caught.below.value} ${topCategory.name}`,
                      value: fmt.whole(topCategory.amount),
                  },
              ]
            : []),
        ...(savings.over.length > 0
            ? [
                  {
                      action: <BudgetsButton>{copy.caught.seeBudgets}</BudgetsButton>,
                      icon: CAUGHT_ICONS.over,
                      key: "over",
                      line: savings.over
                          .map((each) => copy.caught.overBy({ amount: fmt.whole(each.by), name: each.name }).value)
                          .join(", "),
                      title: copy.caught.over({
                          count: String(savings.over.length),
                          total: String(savings.budgetsTotal),
                      }),
                  },
              ]
            : []),
        ...(proCost === null
            ? []
            : [
                  {
                      icon: CAUGHT_ICONS.pro,
                      key: "pro",
                      line: copy.caught.proLine({ cost: fmt.amount(proCost), kept: fmt.whole(savings.kept) }).value,
                      title: copy.caught.pro,
                  },
              ]),
    ];

    return (
        <>
            <InsightsBar>
                <MonthControls empty={empty} month={month} onShare={() => setSharing(true)} />
            </InsightsBar>
            <div className="mt-4 flex flex-col gap-4 pb-6">
                <MeasureStrip measures={figures} />
                {empty ? (
                    <Card panelClassName="p-0">
                        <Empty
                            action={
                                <Button onClick={() => open({ kind: "entry" })}>
                                    <Glyph icon={Add01Icon} size={16} />
                                    {copy.empty.add}
                                </Button>
                            }
                            body={copy.empty.line}
                            kind="panel"
                            title={copy.empty.title({ month: fmt.spanShort(month) })}
                        />
                    </Card>
                ) : (
                    <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                        <div className="flex min-w-0 flex-col gap-4">
                            <DailySpending recap={recap} />
                            <WhereItWent format={format} recap={recap} versus={versus} />
                        </div>
                        <div className="flex min-w-0 flex-col gap-4">
                            <Caught lines={lines} />
                            <Movers format={format} recap={recap} versus={versus} />
                            <DaysLogged format={format} recap={recap} />
                        </div>
                    </div>
                )}
            </div>
            {offer ? <RecapOfferFooter month={month} /> : null}
            <ShareDialog
                format={format}
                monthLabel={fmt.spanName(month)}
                onClose={() => setSharing(false)}
                open={sharing && !empty}
                priorName={priorName}
                recap={recap}
                whole={fmt.whole}
            />
        </>
    );
}
