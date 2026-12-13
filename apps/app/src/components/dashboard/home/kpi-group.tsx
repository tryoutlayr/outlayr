import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Coins01Icon from "@hugeicons/core-free-icons/Coins01Icon";
import PieChartIcon from "@hugeicons/core-free-icons/PieChartIcon";
import PiggyBankIcon from "@hugeicons/core-free-icons/PiggyBankIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { kpis } from "@/lib/dashboard-series";
import { round } from "@/lib/dashboard-series-ledger";
import { netWorthPoints } from "@/lib/dashboard-series-net-worth";
import { isCustomKey, rangeKindOf } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { daysBetween } from "@/lib/ledger";
import { LedgerSettingsContext, useDisplayFormat } from "@/lib/ledger-settings";

import { categorySpend } from "./model";

const PERCENT = 100;
const COMPACT_CHARACTERS = 15;
export const TWO_BY_TWO =
    "@max-3xl:grid @max-3xl:grid-cols-2 @max-3xl:gap-y-5 @max-3xl:divide-x-0 @max-3xl:*:odd:border-e @max-3xl:*:odd:ps-0 @max-3xl:*:odd:pe-3 @max-3xl:*:even:ps-3 @max-3xl:*:even:pe-0";
export const STACKED =
    "@max-sm:flex @max-sm:flex-col @max-sm:gap-y-4 @max-sm:divide-y-0 @max-sm:divide-x-0 @max-sm:*:px-0 @max-sm:*:odd:border-e-0 @max-sm:*:odd:pe-0 @max-sm:*:even:ps-0";

const RULER_MASK = "repeating-linear-gradient(90deg,black 0 2.8px,transparent 2.8px 6px)";

function toneOf(delta: number, good: "down" | "up") {
    return delta > 0 === (good === "up") ? "text-app-income" : "text-app-spend";
}

function Ruler({ fill, prior, value }: { fill: string; prior: number; value: number }) {
    const max = Math.max(Math.abs(value), Math.abs(prior));
    const at = (amount: number) => (max === 0 ? 0 : (Math.abs(amount) / max) * 90);
    const width = at(value);
    return (
        <div aria-hidden className="relative mt-[15px] mb-[13px] hidden h-[9px] @[640px]:block">
            <span
                className="bg-app-rule absolute inset-0"
                style={{ maskImage: RULER_MASK, WebkitMaskImage: RULER_MASK }}
            />
            {width > 0 ? (
                <span
                    className="absolute inset-y-0 left-0"
                    style={{
                        backgroundColor: fill,
                        maskImage: RULER_MASK,
                        WebkitMaskImage: RULER_MASK,
                        width: `${width}%`,
                    }}
                />
            ) : null}
            {prior === 0 ? null : (
                <span
                    className="bg-app-ink ring-app-group absolute -top-[3px] h-[15px] w-[2px] rounded-full ring-2"
                    style={{ left: `calc(${at(prior)}% - 1px)` }}
                />
            )}
        </div>
    );
}

function Delta({ amount, good, label }: { amount: number; good: "down" | "up"; label: ReactNode }) {
    if (amount === 0) {
        return <span className="text-app-caption text-app-muted shrink-0 font-[550]">{label}</span>;
    }
    const rises = amount > 0;
    return (
        <span
            className={`text-app-caption inline-flex shrink-0 items-center gap-0.5 font-[550] ${toneOf(amount, good)}`}
        >
            <span className="sr-only">{rises ? "+" : "−"}</span>
            <HugeiconsIcon icon={rises ? ArrowUp01Icon : ArrowDown01Icon} size={12} strokeWidth={2.2} />
            {label}
        </span>
    );
}

interface CellProps {
    accent: "worth" | "income" | "trace" | "kept";
    amount: string;
    compare: ReactNode;
    delta: ReactNode;
    icon: IconSvgElement;
    label: ReactNode;
    note?: ReactNode;
    prior: number;
    ruler: boolean;
    value: number;
}

function Cell({ accent, amount, compare, delta, icon, label, note, prior, ruler, value }: CellProps) {
    const tone = `var(--color-app-${accent})`;
    return (
        <div
            className="rounded-app-lg bg-app-group flex min-w-0 flex-col border px-3.5 py-3 shadow-(--shadow-app-panel) @[640px]:min-h-[140px] @[640px]:px-4.5 @[640px]:py-4"
            data-long-amount={amount.length > COMPACT_CHARACTERS ? "" : undefined}
            style={{
                backgroundImage: `linear-gradient(125deg, color-mix(in srgb, ${tone} 5%, transparent), transparent 86%)`,
                borderColor: `color-mix(in srgb, ${tone} 12%, var(--color-app-group))`,
            }}
        >
            <div className="flex min-w-0 items-center gap-1.5">
                <span
                    className="text-app-caption @[640px]:text-app-label flex min-w-0 shrink-0 items-center gap-1.5 font-[550]"
                    style={{ color: tone }}
                >
                    <HugeiconsIcon className="hidden @[640px]:block" icon={icon} size={17} strokeWidth={2} />
                    {label}
                </span>
                {note ? (
                    <span className="text-app-caption text-app-muted min-w-0 wrap-anywhere @max-[640px]:sr-only">
                        {note}
                    </span>
                ) : null}
            </div>
            <div className="@container mt-1.5 [--amount-size:var(--text-app-compact)] @[640px]:[--amount-size:var(--text-app-figure)]">
                <div
                    className="dash-figure text-app-ink font-medium tracking-[-0.065em] wrap-anywhere"
                    style={{
                        fontSize: `clamp(var(--text-app-caption), ${166 / amount.length}cqi, var(--amount-size))`,
                        lineHeight: 1.25,
                    }}
                >
                    {amount}
                </div>
            </div>
            {ruler ? <Ruler fill={tone} prior={prior} value={value} /> : null}
            <div className="mt-auto flex min-w-0 flex-wrap items-baseline gap-x-1.5 @max-[640px]:sr-only">
                {ruler ? delta : null}
                <span className="text-app-caption text-app-muted min-w-0 wrap-anywhere">{compare}</span>
            </div>
        </div>
    );
}

export function KpiGroup({ quiet }: { quiet: boolean }) {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const { everyDay: dayCopy, kpi: copy } = useIntlayer("dashboard-home");
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const scope = { accounts: filters.accounts };
    const figures = kpis(ledger, filters.range, scope);
    const picked =
        filters.categories.length > 0 ? categorySpend(ledger, filters.range, scope, filters.categories) : null;
    const spentNow = picked
        ? { ...figures.spent, delta: picked.delta, prior: picked.prior, value: picked.value }
        : figures.spent;
    const through = filters.range.to < ledger.today ? filters.range.to : ledger.today;
    const elapsed = daysBetween(filters.range.from, through) + 1;
    const shown = (value: number) => money(value, ledger.currency);
    const kind = rangeKindOf(filters.range.key);
    let priorWord: string = copy.lastMonth.value;
    if (kind === "quarter") {
        priorWord = copy.lastQuarter.value;
    } else if (kind === "year") {
        priorWord = copy.lastYear.value;
    } else if (isCustomKey(filters.range.key)) {
        priorWord = copy.lastPeriod.value;
    }
    const versus = (prior: number) => copy.versus({ range: `${shown(prior)} ${priorWord}` });
    const priorShare = picked ? picked.share - picked.shareChange : 0;
    // A period with nothing in it has no history worth drawing, and its closing balance says nothing either.
    const now = quiet ? (netWorthPoints(ledger, scope, [ledger.now])[0]?.net ?? 0) : null;
    const netWorth = now ?? figures.netWorth.value;
    const aDay = dayCopy.aDay({ amount: shown(elapsed > 0 ? round(ledger, spentNow.value / elapsed) : 0) }).value;
    const percent = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0, style: "percent" });
    const percentOf = (share: number) => percent.format(share);
    const changeFormat = new Intl.NumberFormat(numberLocale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        style: "percent",
    });
    const percentChangeOf = (delta: number) => changeFormat.format(Math.abs(delta));
    const keptNote =
        figures.kept.share === null
            ? undefined
            : `· ${copy.ofIncome({ percent: percent.format(figures.kept.share) }).value}`;
    const points = (share: number) =>
        copy.points({
            points: (Math.abs(share) * PERCENT).toLocaleString(numberLocale, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
            }),
        });

    return (
        <div
            className={`grid grid-cols-2 gap-2.5 @max-[24rem]:has-[[data-long-amount]]:grid-cols-1 @[640px]:gap-3.5 ${incomeTracking ? "@4xl:grid-cols-4" : ""}`}
        >
            <Cell
                accent="worth"
                amount={shown(netWorth)}
                compare={quiet ? copy.now : versus(figures.netWorth.prior)}
                delta={
                    figures.netWorth.delta === null ? null : (
                        <Delta
                            amount={figures.netWorth.delta}
                            good="up"
                            label={percentChangeOf(figures.netWorth.delta)}
                        />
                    )
                }
                icon={Wallet01Icon}
                label={copy.netWorth}
                prior={figures.netWorth.prior}
                ruler={!quiet}
                value={netWorth}
            />
            {incomeTracking ? (
                <Cell
                    accent="income"
                    amount={shown(figures.income.value)}
                    compare={versus(figures.income.prior)}
                    delta={
                        figures.income.delta === null ? null : (
                            <Delta
                                amount={figures.income.delta}
                                good="up"
                                label={percentChangeOf(figures.income.delta)}
                            />
                        )
                    }
                    icon={Coins01Icon}
                    label={copy.income}
                    prior={figures.income.prior}
                    ruler={!quiet}
                    value={figures.income.value}
                />
            ) : null}
            <Cell
                accent="trace"
                amount={shown(spentNow.value)}
                compare={versus(spentNow.prior)}
                delta={
                    spentNow.delta === null ? null : (
                        <Delta amount={spentNow.delta} good="down" label={percentChangeOf(spentNow.delta)} />
                    )
                }
                icon={ArrowUpRight01Icon}
                label={copy.spent}
                note={`· ${aDay}`}
                prior={spentNow.prior}
                ruler={!quiet}
                value={spentNow.value}
            />
            {incomeTracking && picked ? (
                <Cell
                    accent="trace"
                    amount={percentOf(picked.share)}
                    compare={copy.versus({ range: `${percentOf(priorShare)} ${priorWord}` })}
                    delta={<Delta amount={picked.shareChange} good="down" label={points(picked.shareChange)} />}
                    icon={PieChartIcon}
                    label={copy.ofSpending}
                    prior={priorShare}
                    ruler={!quiet}
                    value={picked.share}
                />
            ) : null}
            {incomeTracking && !picked ? (
                <Cell
                    accent="kept"
                    amount={shown(figures.kept.value)}
                    compare={versus(figures.kept.prior)}
                    delta={
                        figures.kept.delta === null ? null : (
                            <Delta amount={figures.kept.delta} good="up" label={percentChangeOf(figures.kept.delta)} />
                        )
                    }
                    icon={PiggyBankIcon}
                    label={copy.kept}
                    note={keptNote}
                    prior={figures.kept.prior}
                    ruler={!quiet}
                    value={figures.kept.value}
                />
            ) : null}
        </div>
    );
}
