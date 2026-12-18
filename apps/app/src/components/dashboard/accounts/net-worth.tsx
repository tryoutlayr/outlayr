import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { Link } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { useNumberLocale } from "@/lib/exchange-locale";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { EmptyAccounts } from "./accounts-screen";
import { Glyph } from "./glyph";
import { accountRows, monthlyChanges, rangeDays, ratesFor, worthSeries } from "./model";
import type { AccountRow, Rate, WorthRange } from "./model";
import { AccountMoney, fitFigure, useAccountsMoney } from "./money";
import type { WorthChart as WorthPlot } from "./worth-chart";

const RANGES = ["month", "quarter", "sixMonths", "year", "all"] as const satisfies readonly WorthRange[];
const noChart: (props: ComponentProps<typeof WorthPlot>) => null = () => null;
const WorthChart = lazy(async () => ({
    default: await import("./worth-chart").then((module) => module.WorthChart).catch(() => noChart),
}));

interface WorthBook {
    code: string;
    isMain: boolean;
    priced: boolean;
    rate: Rate | null;
    total: number;
    value: number;
}

function rateNumber(value: number, locale: string) {
    return new Intl.NumberFormat(locale, {
        maximumFractionDigits: 4,
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    }).format(value);
}

function buildBooks(ledger: ReturnType<typeof useDashboard>["ledger"], rows: readonly AccountRow[]) {
    const grouped = new Map<string, AccountRow[]>();
    for (const row of rows) {
        grouped.set(row.currency, [...(grouped.get(row.currency) ?? []), row]);
    }
    return [...grouped]
        .map(([code, group]): WorthBook => {
            const isMain = code === ledger.currency;
            const rate = isMain ? null : (ratesFor(ledger, [code])[0] ?? null);
            const priced = isMain || (rate !== null && rate.rate > 0);
            return {
                code,
                isMain,
                priced,
                rate,
                total: roundMoney(
                    group.reduce((sum, row) => sum + row.balance, 0),
                    decimalsFor(code)
                ),
                value: priced
                    ? roundMoney(
                          group.reduce((sum, row) => sum + row.value, 0),
                          decimalsFor(ledger.currency)
                      )
                    : 0,
            };
        })
        .toSorted((a, b) => {
            if (a.isMain !== b.isMain) {
                return a.isMain ? -1 : 1;
            }
            if (a.priced !== b.priced) {
                return a.priced ? -1 : 1;
            }
            if (a.priced && b.priced && b.value !== a.value) {
                return b.value - a.value;
            }
            return a.code.localeCompare(b.code);
        });
}

function useNetWorthModel(range: WorthRange) {
    const { ledger, overview } = useDashboard();
    const rows = accountRows(ledger, overview);
    const points = worthSeries(ledger, rangeDays(ledger, range));
    // A daily range has no months to list, so monthly change keeps the six-month view.
    const closes =
        range === "month" || range === "quarter" ? worthSeries(ledger, rangeDays(ledger, "sixMonths")) : points;
    const changeByDay = new Map(monthlyChanges(closes).map(({ change, point }) => [point.day, change]));
    const opened = rows.map((row) => row.openedDay.slice(0, 7)).toSorted()[0] ?? "";
    const monthly = closes
        .map((point) => ({ change: changeByDay.get(point.day) ?? null, point }))
        .filter(({ point }) => point.day.slice(0, 7) >= opened)
        .toReversed();
    return {
        assets: rows.filter((row) => row.kind === "asset"),
        books: buildBooks(ledger, rows),
        cards: rows.filter((row) => row.kind === "liability"),
        monthly,
        now: points.at(-1),
        points,
        rows,
    };
}

type NetWorthModel = ReturnType<typeof useNetWorthModel>;

function SectionHead({ right, title }: { right?: ReactNode; title: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-3 border-b">
            <h2 className="text-app-label min-w-0 font-semibold wrap-anywhere">{title}</h2>
            {right}
        </div>
    );
}

function Section({
    children,
    className,
    right,
    title,
}: {
    children: ReactNode;
    className?: string;
    right?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={cn("min-w-0", className)}>
            <SectionHead right={right} title={title} />
            {children}
        </section>
    );
}

function Count({ count, text }: { count: number; text: string }) {
    const locale = useNumberLocale();
    const formatted = count.toLocaleString(locale);
    const pieces = text.split(formatted);
    return (
        <>
            {pieces.map((piece, index) => (
                <span key={index}>
                    {piece}
                    {index < pieces.length - 1 ? <span className="font-mono tabular-nums">{formatted}</span> : null}
                </span>
            ))}
        </>
    );
}

function KpiCell({
    caption,
    figure,
    label,
    size,
    tone = "",
}: {
    caption: ReactNode;
    figure: ReactNode;
    label: ReactNode;
    size: string;
    tone?: string;
}) {
    return (
        <div className="grid min-w-0 gap-1">
            <span className="text-app-label font-medium">{label}</span>
            <span
                className={cn(
                    "overflow-x-clip font-mono font-[550] tracking-tight whitespace-nowrap tabular-nums",
                    size,
                    tone
                )}
            >
                {figure}
            </span>
            <span className="text-muted-foreground text-app-caption flex min-h-4 flex-wrap items-center gap-1.5">
                {caption}
            </span>
        </div>
    );
}

function KpiBand({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { columns, kpi, list, net, purchase } = useIntlayer("dashboard-accounts");
    const date = useDateFormat();
    const format = useAccountsMoney();
    const { assets, cards, now, points } = model;
    const [first] = points;
    const last = points.at(-1);
    const change = (last?.net ?? 0) - (first?.net ?? 0);
    let tone = "text-muted-foreground";
    if (change > 0) {
        tone = "text-app-income";
    } else if (change < 0) {
        tone = "text-app-spend";
    }
    const range =
        first && last ? purchase.range({ from: date.day(first.day), to: date.day(last.day) }) : date.day(ledger.today);
    const assetsText = list.accountCount({ count: assets.length }).value;
    const cardsText = net.cardCount({ count: cards.length }).value;
    const liabilities = -(now?.owe ?? 0) || 0;
    const fit = fitFigure(
        [
            format(now?.net ?? 0, ledger.currency),
            format(change, ledger.currency, "always"),
            format(now?.own ?? 0, ledger.currency),
            format(liabilities, ledger.currency),
        ],
        "figure"
    );
    return (
        <div
            className="@container grid grid-cols-2 border-b [--fit-cols:2] @[48rem]:grid-cols-4 @[48rem]:[--fit-cols:4]"
            style={fit.style}
        >
            <div className="min-w-0 py-4 pr-4 @[48rem]:py-5.5 @[48rem]:pr-0">
                <KpiCell
                    size={fit.className}
                    caption={<span className="font-mono tabular-nums">{date.day(ledger.today)}</span>}
                    figure={<AccountMoney amount={now?.net ?? 0} currency={ledger.currency} />}
                    label={kpi.netWorth}
                    tone="text-app-worth"
                />
            </div>
            <div className="@[48rem]:pl-app-gutter min-w-0 border-l py-4 pl-4 @[48rem]:py-5.5">
                <KpiCell
                    size={fit.className}
                    caption={<span className="font-mono tabular-nums">{range}</span>}
                    figure={<AccountMoney amount={change} currency={ledger.currency} sign="always" />}
                    label={columns.change}
                    tone={tone}
                />
            </div>
            <div className="@[48rem]:pl-app-gutter min-w-0 border-t py-4 pr-4 @[48rem]:border-t-0 @[48rem]:border-l @[48rem]:py-5.5 @[48rem]:pr-0">
                <KpiCell
                    size={fit.className}
                    caption={<Count count={assets.length} text={assetsText} />}
                    figure={<AccountMoney amount={now?.own ?? 0} currency={ledger.currency} />}
                    label={net.assets}
                />
            </div>
            <div className="@[48rem]:pl-app-gutter min-w-0 border-t border-l py-4 pl-4 @[48rem]:border-t-0 @[48rem]:py-5.5">
                <KpiCell
                    size={fit.className}
                    caption={<Count count={cards.length} text={cardsText} />}
                    figure={<AccountMoney amount={liabilities} currency={ledger.currency} />}
                    label={net.liabilities}
                    tone={liabilities < 0 ? "text-app-spend" : ""}
                />
            </div>
        </div>
    );
}

function RangeTabs({ onPick, value }: { onPick: (range: WorthRange) => void; value: WorthRange }) {
    const { range: copy } = useIntlayer("dashboard-accounts");
    return (
        <Tabs
            className="gap-0"
            onValueChange={(next) => {
                const picked = RANGES.find((each) => each === next);
                if (picked) {
                    onPick(picked);
                }
            }}
            value={value}
        >
            <TabsList
                className="bg-app-rail rounded-app-sm h-9 p-0.75"
                indicatorClassName="bg-app-group rounded-app-xs shadow-(--shadow-app-segment)"
            >
                {RANGES.map((each) => (
                    <TabsTrigger
                        className="text-app-label text-muted-foreground data-active:text-app-ink rounded-app-xs w-14 flex-none px-2.5 font-medium shadow-none"
                        key={each}
                        value={each}
                    >
                        {copy[each]}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function Row({ label, strong = false, value }: { label: ReactNode; strong?: boolean; value: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            <span className={cn("text-app-ink min-w-0 wrap-anywhere", strong && "font-semibold")}>{label}</span>
            <span
                className={cn(
                    "max-w-[65%] shrink-0 overflow-x-auto overflow-y-hidden font-mono whitespace-nowrap tabular-nums",
                    strong ? "font-semibold" : "font-medium"
                )}
            >
                {value}
            </span>
        </div>
    );
}

function WorthChartSection({ model, range }: { model: NetWorthModel; range: WorthRange }) {
    const { ledger } = useDashboard();
    const { net } = useIntlayer("dashboard-accounts");
    const data = model.points.map((point) => ({ day: point.day, value: point.net }));
    return (
        <Section
            right={
                <span className="text-muted-foreground text-app-caption font-mono font-normal">{ledger.currency}</span>
            }
            title={net.overTime}
        >
            <div className="pt-3" data-motion="dissolve" key={range}>
                <Suspense fallback={<div className="h-52 w-full @[48rem]:h-56" />}>
                    <WorthChart
                        className="h-52 w-full @[48rem]:h-56"
                        color="var(--color-app-worth)"
                        data={data}
                        label={net.overTime.value}
                        range={range}
                        valueAxis={false}
                    />
                </Suspense>
            </div>
        </Section>
    );
}

function CurrencyBooks({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { kpi, net } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { locale } = useLocale();
    const names = new Map(
        currencyOptionsFor(
            model.books.map((book) => book.code),
            locale
        ).map((option) => [option.value, option.label])
    );
    return (
        <Section
            right={
                <span className="text-muted-foreground text-app-caption font-mono font-normal">{ledger.currency}</span>
            }
            title={net.currencyBooks}
        >
            {model.books.map((book) => {
                let value: ReactNode;
                if (book.isMain) {
                    value = <AccountMoney amount={book.total} currency={book.code} />;
                } else if (book.priced) {
                    value = (
                        <span className="inline-flex items-center gap-1.5">
                            <span>
                                <AccountMoney amount={book.value} currency={ledger.currency} />
                            </span>
                            <span className="text-muted-foreground">·</span>
                            <span>
                                <AccountMoney amount={book.total} currency={book.code} />
                            </span>
                        </span>
                    );
                } else {
                    value = <span className="text-app-warn font-sans">{copy.noRate}</span>;
                }
                return <Row key={book.code} label={names.get(book.code) ?? book.code} value={value} />;
            })}
            <Row
                label={kpi.netWorth}
                strong
                value={<AccountMoney amount={model.now?.net ?? 0} currency={ledger.currency} />}
            />
        </Section>
    );
}

function MonthlyChange({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { net } = useIntlayer("dashboard-accounts");
    const date = useDateFormat();
    return (
        <Section title={net.monthlyChange}>
            {model.monthly.map(({ change, point }) => {
                let tone = "text-muted-foreground";
                if (change !== null && change > 0) {
                    tone = "text-app-income";
                } else if (change !== null && change < 0) {
                    tone = "text-app-spend";
                }
                return (
                    <div
                        className="text-app-label flex min-h-11 flex-wrap items-center justify-end gap-x-4 gap-y-1 border-b py-2.5"
                        key={point.day}
                    >
                        <span className="text-muted-foreground flex-1 font-mono font-normal tabular-nums">
                            {date.day(point.day)}
                        </span>
                        <span className="font-mono tabular-nums">
                            <AccountMoney amount={point.net} currency={ledger.currency} />
                        </span>
                        <span className={cn("min-w-24 text-end font-mono tabular-nums", tone)}>
                            {change === null ? null : (
                                <AccountMoney amount={change} currency={ledger.currency} sign="always" />
                            )}
                        </span>
                    </div>
                );
            })}
        </Section>
    );
}

function Rates({ model }: { model: NetWorthModel }) {
    const { ledger } = useDashboard();
    const { net } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const date = useDateFormat();
    const foreign = model.books.filter((book) => !book.isMain);
    if (foreign.length === 0) {
        return null;
    }
    const names = new Map(
        currencyOptionsFor(
            foreign.map((book) => book.code),
            locale
        ).map((option) => [option.value, option.label])
    );
    return (
        <Section
            right={
                <span className="text-muted-foreground text-app-caption font-mono font-normal tabular-nums">
                    {date.day(ledger.today)}
                </span>
            }
            title={net.rates}
        >
            {foreign.map((book) => {
                const value =
                    book.rate && book.priced ? (
                        copy.rateLine({
                            amount: rateNumber(book.rate.rate, numberLocale),
                            from: book.rate.from,
                            to: book.rate.to,
                        })
                    ) : (
                        <span className="text-app-warn font-sans">{copy.noRate}</span>
                    );
                return <Row key={book.code} label={names.get(book.code) ?? book.code} value={value} />;
            })}
        </Section>
    );
}

export function NetWorthScreen() {
    const { kpi, list } = useIntlayer("dashboard-accounts");
    const [range, setRange] = useState<WorthRange>("sixMonths");
    const model = useNetWorthModel(range);
    return (
        <main className="app-page-in @container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <div className="border-b">
                <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-2 py-3">
                    <Link
                        className="text-muted-foreground hover:text-app-ink text-app-label rounded-app-xs inline-flex items-center gap-1 transition-colors focus-visible:outline-offset-2"
                        to="/accounts"
                        viewTransition={viewTransition("push-left", { back: true })}
                    >
                        <Glyph icon={ArrowLeft02Icon} size={16} />
                        {list.title}
                    </Link>
                    <h1 className="text-app-title ms-1 min-w-0 truncate font-semibold">{kpi.netWorth}</h1>
                    {model.rows.length === 0 ? null : (
                        <div className="ms-auto">
                            <RangeTabs onPick={setRange} value={range} />
                        </div>
                    )}
                </header>
                <StatusBars />
            </div>
            {model.rows.length === 0 ? (
                <>
                    <KpiBand model={model} />
                    <div className="mt-4">
                        <EmptyAccounts />
                    </div>
                </>
            ) : (
                <>
                    <KpiBand model={model} />
                    <div className="grid min-w-0 flex-1 grid-cols-1 gap-y-7 pt-5 @[48rem]:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] @[48rem]:gap-y-0 @[48rem]:pt-0">
                        <div className="flex min-w-0 flex-col gap-7 @[48rem]:py-5 @[48rem]:pr-7">
                            <WorthChartSection model={model} range={range} />
                            <CurrencyBooks model={model} />
                        </div>
                        <div className="flex min-w-0 flex-col gap-7 border-t pt-5 @[48rem]:border-t-0 @[48rem]:border-l @[48rem]:py-5 @[48rem]:pl-7">
                            <MonthlyChange model={model} />
                            <Rates model={model} />
                        </div>
                    </div>
                </>
            )}
        </main>
    );
}
