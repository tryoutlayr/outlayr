import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import type { IconSvgElement } from "@hugeicons/react";
import { useNavigate } from "@tanstack/react-router";
import { Kpi } from "panelui-web/kpi";
import type { KpiColor } from "panelui-web/kpi";
import { Menu } from "panelui-web/menu";
import { Tabs } from "panelui-web/tabs";
import { isValidElement } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { viewTransition } from "@/lib/motion";
import { stretch } from "@/lib/svg-stretch";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { Glyph } from "./glyph";
import type { AccountSort, CheckedAge } from "./model";

const TWO_BY_TWO =
    "@max-3xl:grid @max-3xl:grid-cols-2 @max-3xl:gap-y-5 @max-3xl:divide-x-0 @max-3xl:*:odd:border-e @max-3xl:*:odd:ps-0 @max-3xl:*:odd:pe-3 @max-3xl:*:even:ps-3 @max-3xl:*:even:pe-0";
const STACKED =
    "@max-sm:flex @max-sm:flex-col @max-sm:gap-y-4 @max-sm:divide-y-0 @max-sm:divide-x-0 @max-sm:*:px-0 @max-sm:*:odd:border-e-0 @max-sm:*:odd:pe-0 @max-sm:*:even:ps-0";

/** `children` is the change as written, since Kpi.Trend only speaks percentages on its own. */
export function Trend({
    children,
    className = "",
    goodWhenUp = true,
    value,
}: {
    children: string;
    className?: string;
    goodWhenUp?: boolean;
    value: number;
}) {
    return (
        <Kpi.Trend
            aria-label={children}
            className={`font-mono tabular-nums [&_svg]:hidden ${className}`}
            format={() => children}
            goodDirection={goodWhenUp ? "up" : "down"}
            value={value}
            variant="badge"
        />
    );
}

export function Spark({
    className,
    color,
    height,
    values,
}: {
    className: string;
    color?: KpiColor;
    height: number;
    values: readonly number[];
}) {
    if (values.length < 2) {
        return null;
    }
    return (
        <Kpi.Chart
            aria-hidden
            className={`${className} [&_path]:[vector-effect:non-scaling-stroke] ${color ? "" : "[--pu-color:var(--muted-foreground)]"}`}
            color={color}
            data={[...values]}
            height={height}
            ref={stretch}
            strokeWidth={1.5}
        />
    );
}

/** A bar in the ink colour: how far along, with no good or bad reading of it. */
export function Meter({ className = "", max, value }: { className?: string; max: number; value: number }) {
    return (
        <Kpi.Progress
            className={`[&_[role=progressbar]]:bg-muted [--pu-color:var(--foreground)] ${className}`}
            maxValue={max}
            value={value}
        />
    );
}

export function MetricBar({ className = "", color, ratio }: { className?: string; color: string; ratio: number }) {
    const share = Math.max(0, Math.min(1, ratio));
    return (
        <div aria-hidden className={cn("bg-app-rule rounded-app-sm h-2 overflow-hidden", className)}>
            <div
                className="app-segment-in h-full rounded-full"
                style={{ background: color, width: `${share * 100}%` }}
            />
        </div>
    );
}

export function MetricTile({
    caption,
    color,
    icon,
    label,
    ratio,
    text,
    value,
}: {
    caption?: ReactNode;
    color: string;
    icon?: IconSvgElement;
    label: ReactNode;
    ratio?: number;
    /** The figure as written, when `value` renders it some other way, so it can size to the tile. */
    text?: string;
    value: ReactNode;
}) {
    const written = text ?? (isValidElement(value) ? "" : String(value ?? ""));
    // Geist Mono runs about 0.62em a character: a long figure shrinks to the tile instead of clipping.
    const fit =
        written.length > 0
            ? { fontSize: `min(var(--text-app-figure), ${100 / (written.length * 0.62)}cqi)` }
            : undefined;
    return (
        <div className="app-panel app-spark-in @container flex h-full min-w-0 flex-col justify-between gap-2 p-4">
            <span className="text-app-label flex min-w-0 items-center gap-2 font-medium" style={{ color }}>
                {icon ? <Glyph className="shrink-0" icon={icon} size={16} /> : null}
                <span className="wrap-anywhere">{label}</span>
            </span>
            <span
                className="text-app-figure min-w-0 overflow-x-auto font-mono font-semibold tracking-tight whitespace-nowrap tabular-nums"
                style={fit}
            >
                {value}
            </span>
            {ratio === undefined ? null : <MetricBar color={color} ratio={ratio} />}
            {caption ? (
                <span className="text-muted-foreground text-app-caption block min-w-0 wrap-anywhere">{caption}</span>
            ) : null}
        </div>
    );
}

export function MetricBand({ children, className = "" }: { children: ReactNode; className?: string }) {
    return <div className={cn("grid min-w-0 grid-cols-1 gap-3.5 @2xl:grid-cols-3", className)}>{children}</div>;
}

/** `quiet` is the empty band: label and a muted zero, no footer. */
export function KpiCell({
    children,
    color,
    icon,
    label,
    loose = false,
    quiet = false,
    tone = "",
    value,
}: {
    children?: ReactNode;
    color: string;
    icon?: IconSvgElement;
    label: ReactNode;
    loose?: boolean;
    quiet?: boolean;
    /** A text colour class for the figure. */
    tone?: string;
    value: ReactNode;
}) {
    return (
        <Kpi className="gap-0">
            <Kpi.Header>
                {icon ? (
                    <Kpi.Icon style={{ background: `color-mix(in oklab, ${color} 16%, transparent)`, color }}>
                        <Glyph icon={icon} size={16} />
                    </Kpi.Icon>
                ) : null}
                <Kpi.Title className="line-clamp-2 whitespace-normal">{label}</Kpi.Title>
            </Kpi.Header>
            <Kpi.Value
                className={`text-app-figure ${icon || loose ? "mt-2" : "mt-1"} truncate font-mono font-semibold tabular-nums`}
            >
                <span className={quiet ? "text-muted-foreground" : tone}>{value}</span>
            </Kpi.Value>
            {quiet ? null : (
                <Kpi.Footer className={`text-app-caption h-5 ${loose ? "mt-2" : "mt-1"} justify-between`}>
                    {children}
                </Kpi.Footer>
            )}
        </Kpi>
    );
}

export function KpiBand({ children, stacked = true }: { children: ReactNode; stacked?: boolean }) {
    return (
        <Kpi.Group
            className={`rounded-app-3xl lg:grid lg:auto-cols-fr lg:grid-flow-col lg:*:not-first:ps-4! ${TWO_BY_TWO} ${stacked ? STACKED : ""}`}
            surface
        >
            {children}
        </Kpi.Group>
    );
}

export function useCheckedText() {
    const { check } = useIntlayer("dashboard-accounts");
    return (age: CheckedAge) => {
        switch (age.state) {
            case "never": {
                return check.never.value;
            }
            case "today": {
                return check.today.value;
            }
            case "yesterday": {
                return check.yesterday.value;
            }
            case "daysAgo": {
                return check.daysAgo({ count: age.days }).value;
            }
            default: {
                return check.stale({ count: age.days }).value;
            }
        }
    };
}

export function PhoneItem({ children, className = "" }: { children: ReactNode; className?: string }) {
    const { phoneHint } = useIntlayer("dashboard-home").setup;
    return (
        <Menu.Item className={className} disabled title={phoneHint.value}>
            {children}
        </Menu.Item>
    );
}

export function SortMenu({ onSort, sort }: { onSort: (sort: AccountSort) => void; sort: AccountSort }) {
    const { actions } = useIntlayer("dashboard-accounts");
    const navigate = useNavigate();
    const phone = useViewport({ below: 40 });
    const choice = (value: AccountSort, label: ReactNode) => (
        <DropdownMenuItem onClick={() => onSort(value)}>
            {label}
            {sort === value ? <Glyph icon={Tick02Icon} className="text-app-tint ms-auto" size={16} /> : null}
        </DropdownMenuItem>
    );
    let label: ReactNode = sort === "order" ? actions.sortByOrder : actions.sortByBalance;
    if (phone) {
        label = sort === "order" ? actions.yourOrder : actions.byBalance;
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" />}>
                {label}
                <Glyph icon={ChevronDownIcon} className="text-muted-foreground" size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-50" sideOffset={4}>
                {choice("order", actions.yourOrder)}
                {choice("balance", actions.byBalance)}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    onClick={() => navigate({ to: "/accounts/reorder", viewTransition: viewTransition("push-left") })}
                >
                    {actions.reorder}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function Segments<Value extends string>({
    onPick,
    options,
    value,
}: {
    onPick: (value: Value) => void;
    options: readonly { label: ReactNode; value: Value }[];
    value: Value;
}) {
    return (
        <Tabs
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked) {
                    onPick(picked.value);
                }
            }}
            value={value}
        >
            <Tabs.List>
                {options.map((option) => (
                    <Tabs.Trigger key={option.value} value={option.value}>
                        {option.label}
                    </Tabs.Trigger>
                ))}
            </Tabs.List>
        </Tabs>
    );
}

const PHONE_CHART = 1.6;

/** Wide charts flatten to a sliver on a phone, so they take a taller ratio there. */
export function useChartRatio(wide: number) {
    return useViewport({ below: 40 }) ? PHONE_CHART : wide;
}
