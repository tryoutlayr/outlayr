import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Wallet05Icon from "@hugeicons/core-free-icons/Wallet05Icon";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Plot } from "panelui-web/plot";
import { Select } from "panelui-web/select";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { titled, useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { SelectContent } from "@/components/ui/select-content";
import { RECENT_DAYS } from "@/lib/account-view";
import { useChartMotion } from "@/lib/chart-motion";
import { spokenRow } from "@/lib/chart-speech";
import { kpis } from "@/lib/dashboard-series";
import { periodOf } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";

import { EmptyAccounts } from "./accounts-screen";
import { Cell, DataTable, Section } from "./accounts-ui";
import { Glyph } from "./glyph";
import {
    accountsWorth,
    accountRows,
    changeSince,
    inMain,
    monthStart,
    monthlyChanges,
    rangeDays,
    sortRows,
    storedSort,
    worthSeries,
} from "./model";
import type { AccountRow, WorthRange } from "./model";
import { MetricBand, MetricTile, Segments, Spark, useChartRatio } from "./parts";
import { useMonthShort, Y_LABEL } from "./worth-chart";

const CHART = 1262 / 206;
const NAMED = 2;
const THOUSAND = 1000;
const COMPACT_TICKS = 4;
const MONTHLY_TICKS = 12;
const DAILY_TICKS = 6;

function useNetWorthModel(range: WorthRange) {
    const { ledger, overview, accountWorth } = useDashboard();
    const days = rangeDays(ledger, range);
    // A daily range has no months to list, so the table keeps the six-month view.
    const months = range === "month" || range === "quarter" ? rangeDays(ledger, "sixMonths") : days;
    const first = months[0] ?? ledger.today;
    const table = worthSeries(ledger, [addDays(monthStart(first), -1), ...months]);
    const [before] = worthSeries(ledger, [addDays(monthStart(ledger.today), -1)]);
    return {
        before,
        changes: changeSince(ledger, monthStart(ledger.today)),
        recent: (accountWorth ?? accountsWorth(ledger, RECENT_DAYS)).recent,
        points: worthSeries(ledger, days),
        rows: accountRows(ledger, overview),
        table,
    };
}

type NetWorthModel = ReturnType<typeof useNetWorthModel>;

function useMoved() {
    const { net } = useIntlayer("dashboard-accounts");
    const { locale } = useLocale();
    return (rows: readonly AccountRow[], changes: ReadonlyMap<string, number>) => {
        const names = rows.filter((row) => (changes.get(row.id) ?? 0) !== 0).map((row) => row.name);
        if (names.length > NAMED) {
            return net.accounts({ count: names.length }).value;
        }
        return new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
    };
}

function Kpis({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { kpi, net } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const moved = useMoved();
    const { before, changes, points, rows } = model;
    const now = points.at(-1);
    const delta = (key: "held" | "net" | "owe" | "own") => (now?.[key] ?? 0) - (before?.[key] ?? 0);
    const period = date.month(ledger.today.slice(0, 7));
    const signed = (value: number) => money(value, ledger.currency, "always");
    const own = now?.own ?? 0;
    const owed = now?.owe ?? 0;
    return (
        <MetricBand>
            <MetricTile
                caption={
                    <>
                        {signed(delta("net"))} {net.inMonth({ period })}
                    </>
                }
                color="var(--color-app-worth)"
                icon={Wallet05Icon}
                label={kpi.netWorth}
                ratio={own > 0 ? (now?.net ?? 0) / own : 0}
                value={money(now?.net ?? 0, ledger.currency)}
            />
            <MetricTile
                caption={moved(
                    rows.filter((row) => row.kind === "asset"),
                    changes
                )}
                color="var(--color-app-income)"
                icon={BankIcon}
                label={kpi.cashSavings}
                ratio={own > 0 ? (now?.held ?? 0) / own : 0}
                value={money(now?.held ?? 0, ledger.currency)}
            />
            <MetricTile
                caption={moved(
                    rows.filter((row) => row.kind === "liability"),
                    changes
                )}
                color="var(--color-app-trace)"
                icon={CreditCardIcon}
                label={kpi.owe}
                ratio={own > 0 ? owed / own : 0}
                value={money(owed, ledger.currency)}
            />
        </MetricBand>
    );
}

const axis = (value: number) => (Math.abs(value) >= THOUSAND ? `${value / THOUSAND}k` : String(value));
const INTERVALS = 5;
const NICE = [1, 2, 2.5, 5, 8, 10];

/** Even steps that always land a rule on zero, where the bars meet. */
function zeroDomain(values: readonly number[]) {
    const low = Math.min(0, ...values);
    const high = Math.max(0, ...values);
    const raw = (high - low || 1) / INTERVALS;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = (NICE.find((each) => each * power >= raw) ?? 10) * power;
    const bottom = Math.floor(low / step) * step;
    const top = Math.ceil(high / step) * step;
    const domain: [number, number] = [bottom, top];
    return { domain, rows: Math.round((top - bottom) / step) };
}

function Legend({ color, label, line = false }: { color: string; label: ReactNode; line?: boolean }) {
    return (
        <span className="text-muted-foreground text-app-label inline-flex items-center gap-1.5 font-normal">
            <i
                aria-hidden
                className={line ? "h-0.5 w-3 rounded-full" : "size-2 rounded-xs"}
                style={{ background: color }}
            />
            {label}
        </span>
    );
}

function AssetsCard({ model, range }: { model: NetWorthModel; range: WorthRange }) {
    const { ledger } = useDashboard();
    const { kpi, net } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const month = useMonthShort();
    const ratio = useChartRatio(CHART);
    const chartMotion = useChartMotion();
    const monthly = range !== "month" && range !== "quarter";
    const ticks = monthly ? MONTHLY_TICKS : DAILY_TICKS;
    const data = model.points.map((point) => ({
        assets: point.own,
        day: point.day,
        net: point.net,
        owed: -point.owe,
    }));
    const { domain, rows } = zeroDomain(data.flatMap((datum) => [datum.assets, datum.owed, datum.net]));
    return (
        <Section
            title={
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {net.assetsLiabilities}
                    <Legend color="var(--color-app-income)" label={kpi.have} />
                    <Legend color="var(--color-app-trace)" label={kpi.owe} />
                    <Legend color="var(--color-app-worth)" label={kpi.netWorth} line />
                </span>
            }
        >
            <div data-motion="dissolve" key={range}>
                <Plot
                    aspectRatio={ratio}
                    curve="linear"
                    data={data}
                    label={net.assetsLiabilities.value}
                    labelForDatum={(_datum, index) => {
                        const point = model.points[index];
                        return point
                            ? spokenRow(monthly ? month(point.day) : date.day(point.day), [
                                  [kpi.have.value, money(point.own, ledger.currency)],
                                  [kpi.owe.value, money(point.owe, ledger.currency)],
                                  [kpi.netWorth.value, money(point.net, ledger.currency)],
                              ])
                            : "";
                    }}
                    xDataKey="day"
                    yDomain={domain}
                    {...chartMotion}
                >
                    <Plot.Grid dashArray="" rows={rows} />
                    <Plot.Rule color="var(--color-app-strong)" strokeWidth={1} y={0} />
                    <Plot.Bars color="var(--color-app-income)" dataKey="assets" gap={0.82} opacity={0.28} radius={4} />
                    <Plot.Bars color="var(--color-app-trace)" dataKey="owed" gap={0.82} opacity={0.5} radius={4} />
                    <Plot.Line color="var(--color-app-worth)" dataKey="net" strokeWidth={2} />
                    <Plot.Dots color="var(--color-app-worth)" dataKey="net" ringWidth={0} size={3} />
                    <Plot.XAxis
                        className="text-app-micro font-mono tabular-nums"
                        format={(datum) => (monthly ? month(String(datum.day)) : date.day(String(datum.day)))}
                        ticks={Math.min(data.length, ratio === CHART ? ticks : COMPACT_TICKS)}
                    />
                    <Plot.YAxis className={Y_LABEL} format={axis} ticks={rows} />
                    <Plot.Cursor showLine={false} />
                    <Plot.Tooltip
                        className="app-tip"
                        formatValue={(value, key) => money(key === "owed" ? -value : value, ledger.currency)}
                        formatX={(datum) => date.day(String(datum.day))}
                    />
                </Plot>
            </div>
        </Section>
    );
}

function WorthTable({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { columns } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const navigate = useNavigate();
    const rows = sortRows(model.rows, storedSort(ledger));
    return (
        <DataTable
            head={[columns.account, columns.trend, columns.change, columns.balance]}
            numbers={1}
            phoneHidden={[2, 3]}
        >
            {rows.map((row) => {
                const change = model.changes.get(row.id) ?? 0;
                const valued = inMain(ledger, change, row.currency);
                const line = model.recent.get(row.id) ?? [];
                return (
                    <Table.Row className="hover:bg-app-hover relative" key={row.id}>
                        <Cell className="w-full max-w-0">
                            <button
                                className="flex w-full min-w-0 items-center gap-2.5 text-start outline-none after:absolute after:inset-0 focus-visible:underline"
                                onClick={() =>
                                    navigate({
                                        params: { accountId: row.id },
                                        to: "/accounts/$accountId",
                                        viewTransition: viewTransition("push-left"),
                                    })
                                }
                                type="button"
                            >
                                <AccountTile account={row.look} size="logo" />
                                <span className="min-w-0">
                                    <b className="text-app-label block truncate font-medium">{row.name}</b>
                                    <small className="text-muted-foreground text-app-caption block truncate">
                                        {row.currency}
                                    </small>
                                </span>
                            </button>
                        </Cell>
                        <Cell>
                            <Spark
                                className="w-30"
                                color={change >= 0 ? "success" : "destructive"}
                                height={26}
                                values={line}
                            />
                        </Cell>
                        <Cell>
                            <span
                                className={`font-mono tabular-nums ${valued.value >= 0 ? "text-app-income" : "text-app-spend"}`}
                            >
                                {valued.exact ? "" : "~"}
                                {money(valued.value, ledger.currency, "always")}
                            </span>
                        </Cell>
                        <Cell figure>{money(row.balance, row.currency)}</Cell>
                    </Table.Row>
                );
            })}
        </DataTable>
    );
}

function MonthlyChange({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { kpi, net } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const percent = wholePercentFormat(useNumberLocale());
    const date = useDateFormat();
    const { locale } = useLocale();
    const current = ledger.today.slice(0, 7);
    const { income, kept } = kpis(ledger, periodOf(current, 1), { accounts: [] });
    const opened = model.rows.map((row) => row.openedDay.slice(0, 7)).toSorted()[0] ?? "";
    const rows = monthlyChanges(model.table)
        .filter(({ point }) => point.day.slice(0, 7) >= opened)
        .toReversed();
    return (
        <Section title={net.monthlyChange}>
            <div className="flex flex-col">
                {rows.map(({ point, started, change }) => {
                    const month = point.day.slice(0, 7);
                    const year = month.slice(0, 4);
                    return (
                        <details className="text-app-label border-b last:border-0" key={month}>
                            <summary className="cursor-pointer py-2">
                                <span
                                    className={`float-end font-mono tabular-nums ${change >= 0 ? "text-app-income" : "text-app-spend"}`}
                                >
                                    {money(change, ledger.currency, "always")}
                                </span>
                                {titled(date.month(month), locale)}
                                {year === ledger.today.slice(0, 4) ? null : ` ${year}`}
                            </summary>
                            <dl className="grid grid-cols-[1fr_auto] gap-2 pb-3">
                                <dt>{net.started}</dt>
                                <dd className="text-end font-mono tabular-nums">{money(started, ledger.currency)}</dd>
                                <dt>{kpi.have}</dt>
                                <dd className="text-end font-mono tabular-nums">{money(point.own, ledger.currency)}</dd>
                                <dt>{kpi.owe}</dt>
                                <dd className="text-end font-mono tabular-nums">{money(point.owe, ledger.currency)}</dd>
                                <dt>{kpi.netWorth}</dt>
                                <dd className="text-end font-mono tabular-nums">{money(point.net, ledger.currency)}</dd>
                                {month === current ? (
                                    <>
                                        <dt>{net.keptIn({ period: date.month(month) })}</dt>
                                        <dd className="text-app-kept text-end font-mono tabular-nums">
                                            {money(kept.value, ledger.currency)}
                                        </dd>
                                        {kept.share === null ? null : (
                                            <>
                                                <dt>
                                                    {net.ofIncome({ amount: money(income.value, ledger.currency) })}
                                                </dt>
                                                <dd className="text-end font-mono tabular-nums">
                                                    {percent(kept.share)}
                                                </dd>
                                            </>
                                        )}
                                    </>
                                ) : null}
                            </dl>
                        </details>
                    );
                })}
            </div>
        </Section>
    );
}

const RANGES = ["month", "quarter", "sixMonths", "year", "all"] as const satisfies readonly WorthRange[];

/** Five German or Dutch tabs overrun a phone, so a phone gets the approved period dropdown instead. */
function RangePicker({ onPick, value }: { onPick: (range: WorthRange) => void; value: WorthRange }) {
    const { range: copy } = useIntlayer("dashboard-accounts");
    const { filters } = useIntlayer("dashboard");
    const options = RANGES.map((each) => ({ label: copy[each], value: each }));
    return (
        <>
            <div className="max-w-full min-w-0 overflow-x-auto max-sm:hidden">
                <Segments onPick={onPick} options={options} value={value} />
            </div>
            <Select
                items={options.map((option) => ({ label: option.label.value, value: option.value }))}
                onValueChange={(next) => {
                    const picked = RANGES.find((each) => each === next);
                    if (picked) {
                        onPick(picked);
                    }
                }}
                value={value}
            >
                <Select.Trigger
                    aria-label={filters.period.value}
                    className="w-auto sm:hidden"
                    icon={<Glyph icon={ArrowDown01Icon} size={16} />}
                >
                    <Select.Value />
                </Select.Trigger>
                <SelectContent>
                    {options.map((option) => (
                        <Select.Item key={option.value} value={option.value}>
                            {option.label}
                        </Select.Item>
                    ))}
                </SelectContent>
            </Select>
        </>
    );
}

export function NetWorthScreen() {
    const { detail, kpi, list } = useIntlayer("dashboard-accounts");
    const [range, setRange] = useState<WorthRange>("sixMonths");
    const model = useNetWorthModel(range);
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const zero = money(0, ledger.currency);
    return (
        <main className="@container min-w-0 px-4 pb-5 sm:px-6">
            <PageBar
                title={kpi.netWorth}
                leading={
                    <Button
                        aria-label={detail.back.value}
                        nativeButton={false}
                        render={<Link to="/accounts" viewTransition={viewTransition("push-left", { back: true })} />}
                        size="icon"
                        variant="outline"
                    >
                        <Glyph icon={ArrowLeft02Icon} className="text-muted-foreground" />
                    </Button>
                }
            >
                {model.rows.length === 0 ? null : <RangePicker onPick={setRange} value={range} />}
            </PageBar>
            {model.rows.length === 0 ? (
                <>
                    <MetricBand>
                        <MetricTile
                            color="var(--color-app-worth)"
                            icon={Wallet05Icon}
                            label={kpi.netWorth}
                            value={zero}
                        />
                        <MetricTile
                            color="var(--color-app-income)"
                            icon={BankIcon}
                            label={kpi.cashSavings}
                            value={zero}
                        />
                        <MetricTile color="var(--color-app-trace)" icon={CreditCardIcon} label={kpi.owe} value={zero} />
                    </MetricBand>
                    <div className="mt-4">
                        <EmptyAccounts />
                    </div>
                </>
            ) : (
                <>
                    <Kpis model={model} />
                    <div className="mt-4 flex flex-col gap-3.5">
                        <AssetsCard model={model} range={range} />
                        <div className="grid min-w-0 grid-cols-1 gap-3.5 @4xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                            <Section title={list.title}>
                                <WorthTable model={model} />
                            </Section>
                            <MonthlyChange model={model} />
                        </div>
                    </div>
                </>
            )}
        </main>
    );
}
