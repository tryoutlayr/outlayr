import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Period, SoldTier } from "@outlayr/money/pro-catalog";
import { RollingNumber } from "panelui-web/rolling-number";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";
import type { FreeLimits } from "@/lib/free-limits";
import type { PaywallFigure } from "@/lib/paywall-prices";
import { cn } from "@/lib/utils";

export type CompareCell = { kind: "limit"; value: number } | "noCap" | "all" | "yes" | "no";

export type CompareRowKey =
    | "autoLog"
    | "captures"
    | "accounts"
    | "currencies"
    | "budgets"
    | "installmentApps"
    | "payoffPlans"
    | "profiles"
    | "aiMatching"
    | "webSync"
    | "bankSync";

export interface CompareRow {
    readonly banking: CompareCell;
    readonly free: CompareCell;
    readonly key: CompareRowKey;
    readonly pro: CompareCell;
}

export function compareRows(limits: FreeLimits): readonly CompareRow[] {
    return [
        {
            banking: "noCap",
            free: { kind: "limit", value: FREE_AUTO_LOG },
            key: "autoLog",
            pro: "noCap",
        },
        {
            banking: "noCap",
            free: { kind: "limit", value: limits.captures },
            key: "captures",
            pro: "noCap",
        },
        {
            banking: "noCap",
            free: { kind: "limit", value: limits.accounts },
            key: "accounts",
            pro: "noCap",
        },
        {
            banking: "all",
            free: { kind: "limit", value: limits.currencies },
            key: "currencies",
            pro: "all",
        },
        {
            banking: "noCap",
            free: { kind: "limit", value: limits.budgets },
            key: "budgets",
            pro: "noCap",
        },
        {
            banking: "noCap",
            free: { kind: "limit", value: limits.installmentApps },
            key: "installmentApps",
            pro: "noCap",
        },
        {
            banking: "noCap",
            free: { kind: "limit", value: limits.payoffPlans },
            key: "payoffPlans",
            pro: "noCap",
        },
        {
            banking: "noCap",
            free: { kind: "limit", value: limits.profiles },
            key: "profiles",
            pro: "noCap",
        },
        { banking: "yes", free: "no", key: "aiMatching", pro: "yes" },
        { banking: "yes", free: "yes", key: "webSync", pro: "yes" },
        { banking: "yes", free: "no", key: "bankSync", pro: "no" },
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

export function PriceFigure({ className, figure }: { className?: string; figure: PaywallFigure }) {
    const format = { ...FIGURE_FORMAT, currency: figure.currency };
    return (
        <>
            {/* The rolling digit strips would be read as every digit at once. */}
            <span aria-hidden="true">
                <RollingNumber
                    className={cn("text-app-title font-mono font-medium tabular-nums", className)}
                    format={format}
                    locales={figure.locale}
                    value={figure.amount}
                />
            </span>
            <span className="sr-only">{new Intl.NumberFormat(figure.locale, format).format(figure.amount)}</span>
        </>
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
    if (cell === "noCap") {
        return <span className="text-app-label">{copy.compare.noCap}</span>;
    }
    if (cell === "all") {
        return <span className="text-app-label">{copy.compare.all}</span>;
    }
    if (cell === "yes") {
        return <span className="text-app-label">{copy.compare.yes}</span>;
    }
    if (cell === "no") {
        return <span className="text-app-label">{copy.compare.no}</span>;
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
        <div className="@container min-w-0">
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
                        <th aria-hidden="true" className={cn(HEAD_CELL, "w-[42%]")} scope="col" />
                        <th className={cn(HEAD_CELL, "text-app-label w-[18%] font-semibold")} scope="col">
                            {mode === "held" ? copy.compare.header.before : copy.compare.header.free}
                        </th>
                        {tiers.map((key) => (
                            <th
                                key={key}
                                className={cn(
                                    HEAD_CELL,
                                    "text-app-label w-[40%] font-semibold @[440px]:w-[20%]",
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
