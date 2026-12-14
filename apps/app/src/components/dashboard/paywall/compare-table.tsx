import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Period, SoldTier } from "@outlayr/money/pro-catalog";
import { RollingNumber } from "panelui-web/rolling-number";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";
import type { FreeLimits } from "@/lib/free-limits";
import type { PaywallFigure } from "@/lib/paywall-prices";
import { cn } from "@/lib/utils";

type Prices = ReturnType<typeof import("@/lib/paywall-prices").paywallPrices>;

export type CompareCell =
    | { kind: "limit"; value: number; unit?: "mo" | "30d" }
    | { kind: "pair"; values: readonly [number, number] }
    | "unlimited"
    | "none"
    | "tick";

export type CompareRowKey =
    | "webSync"
    | "autoLog"
    | "captures"
    | "accounts"
    | "currencies"
    | "budgets"
    | "installments"
    | "aiMatching"
    | "bankSync";

export interface CompareRow {
    readonly banking: CompareCell;
    readonly free: CompareCell;
    readonly key: CompareRowKey;
    readonly pro: CompareCell;
}

export function compareRows(limits: FreeLimits): readonly CompareRow[] {
    return [
        { banking: "tick", free: "tick", key: "webSync", pro: "tick" },
        {
            banking: "unlimited",
            free: { kind: "limit", unit: "mo", value: FREE_AUTO_LOG },
            key: "autoLog",
            pro: "unlimited",
        },
        {
            banking: "unlimited",
            free: { kind: "limit", unit: "30d", value: limits.captures },
            key: "captures",
            pro: "unlimited",
        },
        {
            banking: "unlimited",
            free: { kind: "limit", value: limits.accounts },
            key: "accounts",
            pro: "unlimited",
        },
        {
            banking: "unlimited",
            free: { kind: "limit", value: limits.currencies },
            key: "currencies",
            pro: "unlimited",
        },
        {
            banking: "unlimited",
            free: { kind: "limit", value: limits.budgets },
            key: "budgets",
            pro: "unlimited",
        },
        {
            banking: "unlimited",
            free: { kind: "pair", values: [limits.installmentApps, limits.payoffPlans] },
            key: "installments",
            pro: "unlimited",
        },
        { banking: "tick", free: "none", key: "aiMatching", pro: "tick" },
        { banking: "tick", free: "none", key: "bankSync", pro: "none" },
    ];
}

const FIGURE_FORMAT = { style: "currency", trailingZeroDisplay: "stripIfInteger" } as const;

const SELECTED = "app-compare-sel";
const SELECTED_TOP = "app-compare-sel app-compare-sel-top";
const TABLE = "w-full table-fixed border-separate border-spacing-0";
const HEAD_CELL = "border-app-rule border-b px-1 pt-2 pb-3 text-center align-top";

function stagger(index: number): CSSProperties & { "--i": number } {
    return { "--i": index };
}

function PriceFigure({ figure }: { figure: PaywallFigure }) {
    const format = { ...FIGURE_FORMAT, currency: figure.currency };
    return (
        <>
            {/* The rolling digit strips would be read as every digit at once. */}
            <span aria-hidden="true">
                <RollingNumber
                    className="text-app-title font-mono font-medium tabular-nums"
                    format={format}
                    locales={figure.locale}
                    value={figure.amount}
                />
            </span>
            <span className="sr-only">{new Intl.NumberFormat(figure.locale, format).format(figure.amount)}</span>
        </>
    );
}

export function PriceBlock({ period, price }: { period: Period; price: Prices["pro"] }) {
    const copy = useIntlayer("paywall");
    const figure = period === "monthly" ? price.figures.monthly : price.figures.annual;
    return (
        <span className="ml-auto flex min-w-0 flex-col items-end gap-0.5">
            <span className="flex items-baseline gap-1">
                <PriceFigure figure={figure} />
                <span className="text-app-caption text-muted-foreground">
                    {period === "monthly" ? copy.perMonth : copy.perYear}
                </span>
            </span>
            <span className="text-app-caption text-muted-foreground font-mono tabular-nums">
                {period === "monthly" ? copy.compare.billedMonthly : `${price.annualPerMonth} ${copy.perMo.value}`}
            </span>
        </span>
    );
}

/** The held subscription's own charge: no catalog price stands in when the plan has none. */
function HeldPriceBlock({ amount, currency, period }: { amount: number; currency: string; period: Period | null }) {
    const copy = useIntlayer("paywall");
    const { locale } = useLocale();
    return (
        <span className="ml-auto flex min-w-0 flex-col items-end gap-0.5">
            <span className="flex items-baseline gap-1">
                <PriceFigure figure={{ amount, currency, locale }} />
                {period === null ? null : (
                    <span className="text-app-caption text-muted-foreground">
                        {period === "monthly" ? copy.perMonth : copy.perYear}
                    </span>
                )}
            </span>
        </span>
    );
}

function Cell({ cell }: { cell: CompareCell }) {
    const copy = useIntlayer("paywall");
    if (cell === "tick") {
        return (
            <>
                <span aria-hidden="true" className="text-app-tint inline-flex items-center justify-center">
                    <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={2.2} />
                </span>
                <span className="sr-only">{copy.compare.included}</span>
            </>
        );
    }
    if (cell === "none") {
        return (
            <>
                <span aria-hidden="true" className="text-muted-foreground">
                    –
                </span>
                <span className="sr-only">{copy.compare.notIncluded}</span>
            </>
        );
    }
    if (cell === "unlimited") {
        return <span className="text-app-label">{copy.compare.unlimited}</span>;
    }
    if (cell.kind === "pair") {
        const [first, second] = cell.values;
        return (
            <span className="font-mono tabular-nums">
                {first === second ? copy.compare.each({ n: first }) : `${first} / ${second}`}
            </span>
        );
    }
    if (cell.unit === "mo") {
        return <span className="font-mono tabular-nums">{copy.compare.perMonth({ n: cell.value })}</span>;
    }
    if (cell.unit === "30d") {
        return <span className="font-mono tabular-nums">{copy.compare.per30Days({ n: cell.value })}</span>;
    }
    return <span className="font-mono tabular-nums">{cell.value}</span>;
}

function RowLabel({ rowKey }: { rowKey: CompareRowKey }) {
    const copy = useIntlayer("paywall");
    const { rows } = copy.compare;
    const label = rows[rowKey];
    let sub: ReactNode = null;
    if (rowKey === "captures") {
        sub = rows.capturesSub;
    } else if (rowKey === "bankSync") {
        sub = rows.bankSyncSub;
    }
    return (
        <th className="border-app-rule border-t text-start align-middle" scope="row">
            <div className="flex min-h-10 flex-col justify-center py-2 pr-3">
                <span className="text-app-label wrap-break-word hyphens-auto">{label}</span>
                {sub ? <span className="text-app-caption text-muted-foreground">{sub}</span> : null}
            </div>
        </th>
    );
}

function DataCell({
    children,
    last,
    selected,
    secondary,
}: {
    children: ReactNode;
    last: boolean;
    selected: boolean;
    secondary?: boolean;
}) {
    return (
        <td
            className={cn(
                "border-app-rule border-t align-middle",
                secondary && "hidden @[440px]:table-cell",
                selected && SELECTED,
                last && selected && "rounded-b-app-lg"
            )}
        >
            <div className="flex min-h-10 items-center justify-center px-1 py-1 text-center wrap-anywhere">
                {children}
            </div>
        </td>
    );
}

function HeldSwitch({ onSwitch, switching }: { onSwitch: () => void; switching: boolean }) {
    const copy = useIntlayer("paywall");
    return (
        <button
            className="border-app-rule text-app-label hover:bg-app-fill rounded-app-sm inline-flex items-center gap-1 border px-2 py-0.5 font-medium disabled:cursor-default"
            disabled={switching}
            onClick={onSwitch}
            type="button"
        >
            {copy.compare.header.switch}
            <HugeiconsIcon icon={ArrowRight01Icon} size={12} strokeWidth={2} />
        </button>
    );
}

export function CompareTable({
    heldPrice,
    mode,
    onSwitch,
    period = null,
    switching = false,
    tier,
}: {
    heldPrice?: { amount: number; currency: string } | null;
    mode: "held" | "offer";
    onSwitch?: () => void;
    period?: Period | null;
    switching?: boolean;
    tier: SoldTier | null;
}) {
    const copy = useIntlayer("paywall");
    const rows = compareRows(FREE_LIMITS);
    const tiers = ["pro", "pro_banking"] as const;
    const labels = { pro: copy.compare.header.pro, pro_banking: copy.compare.header.banking };
    const secondary = (key: SoldTier) => key !== (tier ?? "pro_banking");
    return (
        <div className="@container">
            {heldPrice || onSwitch ? (
                <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
                    {heldPrice ? (
                        <HeldPriceBlock amount={heldPrice.amount} currency={heldPrice.currency} period={period} />
                    ) : null}
                    {onSwitch ? <HeldSwitch onSwitch={onSwitch} switching={switching} /> : null}
                </div>
            ) : null}
            <table className={TABLE}>
                <thead>
                    <tr>
                        <th aria-hidden="true" className={HEAD_CELL} scope="col" />
                        <th
                            className={cn(HEAD_CELL, "text-app-label w-[24%] font-semibold @[440px]:w-1/5")}
                            scope="col"
                        >
                            {mode === "held" ? copy.compare.header.before : copy.compare.header.free}
                        </th>
                        {tiers.map((key) => (
                            <th
                                key={key}
                                className={cn(
                                    HEAD_CELL,
                                    "text-app-label w-[34%] font-semibold @[440px]:w-[23%]",
                                    secondary(key) && "hidden @[440px]:table-cell",
                                    key === tier && SELECTED_TOP,
                                    key === tier && "rounded-t-app-lg"
                                )}
                                scope="col"
                            >
                                {mode === "held" && key === tier ? copy.yourPlan : labels[key]}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, index) => (
                        <tr className="app-row-in" key={row.key} style={stagger(index)}>
                            <RowLabel rowKey={row.key} />
                            <DataCell last={index === rows.length - 1} selected={false}>
                                <Cell cell={row.free} />
                            </DataCell>
                            {tiers.map((key) => (
                                <DataCell
                                    key={key}
                                    last={index === rows.length - 1}
                                    selected={tier === key}
                                    secondary={secondary(key)}
                                >
                                    <Cell cell={key === "pro" ? row.pro : row.banking} />
                                </DataCell>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
