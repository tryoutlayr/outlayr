import { useState } from "react";
import type { CSSProperties } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { logoUrl } from "@/components/dashboard/accounts/identity-picker";
import { titled, useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { usePresetLabel } from "@/components/dashboard/settings/categories/preset-label";
import { MerchantTile } from "@/components/ledger/tiles";
import { useDisplayFormat } from "@/lib/ledger-settings";

const CURRENCY = "USD";
const SPENT = 1684.2;
// Five earlier months, then this month so far, which ends the trace on the figure above it.
const TRACE = [2010, 2150, 2140, 1910, 1950, SPENT] as const;
const CEILING = 2400;
const TICKS = [2400, 1800, 1200, 600, 0] as const;

const ROWS = [
    { amount: -68.25, category: "Groceries", domain: "gamaenlinea.com", merchant: "Gama Supermercados" },
    { amount: -12.75, category: "Transport", domain: "uber.com", merchant: "Uber" },
    { amount: -39, category: "Subscriptions", domain: "figma.com", merchant: "Figma" },
] as const;

type Stagger = CSSProperties & { "--i": number };

const stagger = (index: number): Stagger => ({ "--i": index });

// Points sit in the middle of each month's column so the labels below line up under them.
const pointX = (index: number) => ((index + 0.5) / TRACE.length) * 100;
const pointY = (value: number) => (1 - value / CEILING) * 100;
const POINTS = TRACE.map((value, index) => ({ x: pointX(index), y: pointY(value) }));
const LINE = POINTS.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" ");
const AREA = `${LINE} L${POINTS.at(-1)?.x ?? 0} 100 L${POINTS[0]?.x ?? 0} 100 Z`;

const monthKeys = (now: number) => {
    const date = new Date(now);
    return TRACE.map((_, index) =>
        new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - (TRACE.length - 1 - index), 1))
            .toISOString()
            .slice(0, 7)
    );
};

export function LedgerPreview() {
    const copy = useIntlayer("sign-in");
    const { locale } = useLocale();
    const { money } = useDisplayFormat();
    const { compact } = useWholeMoney(CURRENCY);
    const date = useDateFormat();
    const presetLabel = usePresetLabel();
    const [now] = useState(() => Date.now());
    const months = monthKeys(now);
    return (
        <div className="app-rise-in border-app-rule bg-background rounded-app-xl w-full border p-6">
            {/* Server and browser clocks can sit on different UTC months. */}
            <div className="border-app-rule flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b pb-4">
                <p className="text-app-heading font-semibold" suppressHydrationWarning>
                    {titled(date.month(months.at(-1) ?? ""), locale)}
                </p>
                <span className="text-muted-foreground text-app-caption">{copy.example}</span>
            </div>
            <p className="text-muted-foreground text-app-caption mt-4">{copy.spentSoFar}</p>
            <p className="dash-figure text-app-figure mt-1 font-semibold">{money(SPENT, CURRENCY)}</p>
            <div className="text-muted-foreground text-app-caption dash-figure mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
                {/* Labels share one grid cell so the column takes the widest one, each offset to its gridline.
                    Node's and Chrome's ICU can word compact currency differently, so the server's text stands. */}
                <div className="grid h-28 text-right">
                    {TICKS.map((tick) => (
                        <span
                            className="relative col-start-1 row-start-1 h-4 -translate-y-1/2 leading-4 whitespace-nowrap"
                            key={tick}
                            style={{ top: `${pointY(tick)}%` }}
                            suppressHydrationWarning
                        >
                            {compact(tick)}
                        </span>
                    ))}
                </div>
                <div className="app-chart-in relative h-28">
                    <svg
                        className="absolute inset-0 size-full overflow-visible"
                        preserveAspectRatio="none"
                        viewBox="0 0 100 100"
                    >
                        {TICKS.map((tick) => (
                            <line
                                className="stroke-app-rule"
                                key={tick}
                                strokeDasharray={tick === 0 ? undefined : "3 3"}
                                vectorEffect="non-scaling-stroke"
                                x1={0}
                                x2={100}
                                y1={pointY(tick)}
                                y2={pointY(tick)}
                            />
                        ))}
                        <path className="fill-app-trace/8" d={AREA} />
                        <path
                            className="stroke-app-trace"
                            d={LINE}
                            fill="none"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                        />
                    </svg>
                    {/* Dots stay round in HTML; the stretched SVG would squash them. */}
                    {POINTS.map((point) => (
                        <span
                            className="bg-app-trace ring-background absolute size-1.5 -translate-1/2 rounded-full ring-2"
                            key={point.x}
                            style={{ left: `${point.x}%`, top: `${point.y}%` }}
                        />
                    ))}
                </div>
                <div className="col-start-2 mt-2 grid grid-cols-6 text-center">
                    {months.map((key) => (
                        <span className="min-w-0 truncate" key={key} suppressHydrationWarning>
                            {date.monthShort(key)}
                        </span>
                    ))}
                </div>
            </div>
            <div className="border-app-rule mt-5 border-t pt-1">
                {ROWS.map((row, index) => (
                    <div
                        className="app-row-in grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2.5"
                        key={row.domain}
                        style={stagger(index)}
                    >
                        <MerchantTile imageUrl={logoUrl(row.domain)} name={row.merchant} size="logo" />
                        <span className="min-w-0">
                            <span className="text-app-body block font-medium wrap-anywhere">{row.merchant}</span>
                            <span className="text-muted-foreground text-app-caption block wrap-anywhere">
                                {presetLabel(row.category)}
                            </span>
                        </span>
                        <span className="dash-figure text-app-body text-app-spend text-right font-medium whitespace-nowrap">
                            {money(row.amount, CURRENCY)}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
