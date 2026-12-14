import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import type { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Kpi } from "panelui-web/kpi";
import type { KpiGoodDirection } from "panelui-web/kpi";
import type { ComponentProps, CSSProperties, ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import type { DashboardSearch } from "@/components/dashboard/shell/filters";
import { viewTransition } from "@/lib/motion";

const PERCENT = 100;
const TENTHS = 10;

export const FIGURE = "dash-figure";

/** A style that also carries the stagger index the motion classes read. */
export const stepStyle = (index: number, style: CSSProperties = {}): CSSProperties & { "--i": number } => ({
    "--i": index,
    ...style,
});
export const NOTE = "text-muted-foreground text-app-label leading-5";
export const STATEMENT = "text-app-title font-semibold";
export const BADGE = "text-app-caption! h-6 rounded-app-xs px-2 font-medium";

interface CardProps extends Omit<ComponentProps<"section">, "title"> {
    action?: ReactNode;
    footer?: ReactNode;
    panelClassName?: string;
    /** A sentence that is the card's finding, set as a heading rather than a label. */
    statement?: ReactNode;
    title?: ReactNode;
}

/** The outline panel: a title row and a flat surface, with no tray set into it. */
export function Card({
    action,
    children,
    className = "",
    footer,
    panelClassName = "",
    statement,
    title,
    ...props
}: CardProps) {
    const headed = title !== undefined || statement !== undefined;
    return (
        <section className={`app-rise-in app-panel flex min-w-0 flex-col ${className}`} {...props}>
            {headed ? (
                <div className="flex min-h-12 shrink-0 items-start gap-3 px-4 pt-3.5 pb-2.5">
                    <h2
                        className={`text-app-title min-w-0 font-semibold ${statement === undefined ? "" : "text-foreground"}`}
                    >
                        {statement === undefined ? title : statement}
                    </h2>
                    {action ? <div className="ml-auto shrink-0 self-center">{action}</div> : null}
                </div>
            ) : null}
            <div className={`flex-1 ${panelClassName}`}>{children}</div>
            {footer ? <div className="border-app-rule shrink-0 border-t px-4 py-3">{footer}</div> : null}
        </section>
    );
}

/** The panel with nothing set into it, for content that sits on the surface itself. */
export function Tray({ children, className = "", ...props }: ComponentProps<"section">) {
    return (
        <section className={`app-rise-in app-panel flex min-w-0 flex-col ${className}`} {...props}>
            {children}
        </section>
    );
}

const GAUGE_SEGMENTS = 20;

type MeasureTone = "income" | "kept" | "muted" | "spend";

const TONE_TEXT: Record<MeasureTone, string> = {
    income: "text-app-income",
    kept: "text-app-kept",
    muted: "text-muted-foreground",
    spend: "text-app-spend",
};

const TONE_FILL: Record<MeasureTone, string> = {
    income: "var(--color-app-income)",
    kept: "var(--color-app-kept)",
    muted: "var(--color-app-ghost)",
    spend: "var(--color-app-trace)",
};

export interface Measure {
    change?: ReactNode;
    /** A share of a whole the screen already knows, from 0 to 1. Left off when there is no such whole. */
    gauge?: number | null;
    icon?: ComponentProps<typeof HugeiconsIcon>["icon"];
    label: ReactNode;
    tone?: MeasureTone;
    value: ReactNode;
    compare?: ReactNode;
}

/** A segmented bar: how much of the whole the figure takes. Decorative, since the comparison spells it out. */
function Gauge({ share, tone }: { share: number; tone: MeasureTone }) {
    const filled = Math.round(Math.min(Math.max(share, 0), 1) * GAUGE_SEGMENTS);
    return (
        <span aria-hidden className="mt-2 flex h-1 gap-0.5 overflow-hidden [contain:inline-size]">
            {Array.from({ length: GAUGE_SEGMENTS }, (_, index) => (
                <span
                    className="min-w-0 flex-1"
                    key={index}
                    style={{ background: index < filled ? TONE_FILL[tone] : "var(--color-app-strong)" }}
                />
            ))}
        </span>
    );
}

/** A long amount can claim a wider column or a row of its own without splitting its digits. */
export function MeasureStrip({ measures }: { measures: readonly Measure[] }) {
    return (
        <div className="app-panel @container flex flex-wrap gap-4 p-4">
            {measures.map((measure, index) => {
                const tone = measure.tone ?? "muted";
                return (
                    <div
                        className="app-rise-in @min-[50rem]:not-first:border-app-rule max-w-full min-w-min grow basis-[calc(50%-0.5rem)] @min-[50rem]:basis-0 @min-[50rem]:not-first:border-l @min-[50rem]:not-first:pl-4"
                        key={index}
                        style={stepStyle(index)}
                    >
                        <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-app-muted text-app-label flex min-w-0 items-center gap-1.5 font-medium [overflow-wrap:anywhere]">
                                {measure.icon ? <Glyph icon={measure.icon} size={14} /> : null}
                                <span className="min-w-0">{measure.label}</span>
                            </span>
                            {measure.change ? <span className="ml-auto shrink-0">{measure.change}</span> : null}
                        </div>
                        <div
                            className={`mt-1.5 whitespace-nowrap ${FIGURE} text-app-title @min-[19rem]:text-app-compact @min-[42rem]:text-app-heading @min-[60rem]:text-app-figure font-medium ${measure.tone ? TONE_TEXT[tone] : "text-app-ink"}`}
                        >
                            {measure.value}
                        </div>
                        {measure.gauge === undefined || measure.gauge === null ? null : (
                            <Gauge share={measure.gauge} tone={tone} />
                        )}
                        {measure.compare === undefined ? null : (
                            <div className="text-muted-foreground text-app-caption mt-1.5 flex min-w-0 items-center gap-2 leading-4">
                                {measure.compare}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

const signedPercent = (delta: number) => {
    const percent = Math.round(delta * PERCENT * TENTHS) / TENTHS;
    return `${percent > 0 ? "+" : ""}${percent}%`;
};

export type Tone = "bad" | "flat" | "good";

/** What a change means: up is good when more is better, and no change is flat. */
export function toneOf(delta: number, goodDirection: KpiGoodDirection): Tone {
    if (delta === 0 || goodDirection === "none") {
        return "flat";
    }
    return delta > 0 === (goodDirection === "up") ? "good" : "bad";
}

const DIRECTION = { bad: "down", flat: "none", good: "up" } as const satisfies Record<Tone, KpiGoodDirection>;

/** The frames' trend pill, label as written. The frames draw it without Kpi.Trend's arrow. */
export function Pill({ children, tone }: { children: string; tone: Tone }) {
    return (
        <Kpi.Trend
            aria-label={children}
            className={`${FIGURE} [&_svg]:hidden`}
            format={() => children}
            goodDirection={DIRECTION[tone]}
            value={tone === "flat" ? 0 : 1}
            variant="badge"
        />
    );
}

/** A change against another span as a signed percent, coloured by whether that direction is good. */
export function Change({ delta, goodDirection = "up" }: { delta: number | null; goodDirection?: KpiGoodDirection }) {
    if (delta === null) {
        return null;
    }
    return <Pill tone={toneOf(delta, goodDirection)}>{signedPercent(delta)}</Pill>;
}

/** A plain figure in the same pill as a change, for a share that is neither good nor bad. */
export function Flat({ children }: { children: string }) {
    return <Pill tone="flat">{children}</Pill>;
}

export function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
    return <span className={`${NOTE} min-w-0 truncate ${className}`}>{children}</span>;
}

export function Swatch({ color }: { color: string }) {
    return <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-xs" style={{ background: color }} />;
}

/** A filled share of a track. `value` and `max` are amounts; a track with no max is empty. */
export function Track({
    className = "",
    color,
    max,
    value,
}: {
    className?: string;
    color: string;
    max: number;
    value: number;
}) {
    const share = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
    return (
        <span aria-hidden className={`block h-2 overflow-hidden rounded-full ${className}`}>
            <span className="block h-full rounded-full" style={{ background: color, width: `${share * PERCENT}%` }} />
        </span>
    );
}

export type Onward =
    | "/accounts/net-worth"
    | "/insights"
    | "/insights/breakdown"
    | "/insights/cash-flow"
    | "/insights/recap"
    | "/insights/reports"
    | "/insights/year"
    | "/transactions";

/** The search a link out of a card carries: the accounts always, the span only between Insights tabs. */
export const onwardSearch =
    (to: Onward, category?: string) =>
    (prev: DashboardSearch): DashboardSearch => ({
        accounts: prev.accounts,
        category,
        period: to.startsWith("/insights") ? prev.period : undefined,
    });

/** The outline button that closes a card by opening the screen its finding belongs to. */
export function OnwardButton({ category, children, to }: { category?: string; children: ReactNode; to: Onward }) {
    return (
        <Button
            className="h-7.5 px-2.5"
            render={<Link viewTransition={viewTransition("push-left")} search={onwardSearch(to, category)} to={to} />}
            size="sm"
            variant="outline"
        >
            {children}
            <Glyph icon={ArrowUpRight01Icon} size={16} />
        </Button>
    );
}
