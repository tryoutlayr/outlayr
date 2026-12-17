import { lazy, Suspense } from "react";
import type { ComponentProps, ReactNode } from "react";

import type { MonthBar, MonthBars as MonthBarsPlot } from "../overview/month-bars";
import { FIGURE } from "../parts";

const noBars: (props: ComponentProps<typeof MonthBarsPlot>) => null = () => null;
const MonthBars = lazy(async () => ({
    default: await import("../overview/month-bars").then((module) => module.MonthBars).catch(() => noBars),
}));

export interface EvidenceStat {
    label: ReactNode;
    value: ReactNode;
}

export interface EvidenceMerchant {
    amount: ReactNode;
    id: string;
    name: string;
}

export interface EvidenceChart {
    bars: readonly MonthBar[];
    color: string;
    formatAxis: (value: number) => string;
    label: string;
    title: ReactNode;
}

export interface EvidenceProps {
    actions?: ReactNode;
    chart?: EvidenceChart | null;
    detail?: ReactNode;
    figure: {
        label: ReactNode;
        note?: ReactNode;
        value: ReactNode;
    };
    merchants: readonly EvidenceMerchant[];
    merchantsTitle: ReactNode;
    stats: readonly EvidenceStat[];
}

function StatRow({ label, value }: EvidenceStat) {
    return (
        <div className="border-app-rule text-app-label flex min-h-9 items-center justify-between gap-3 border-b">
            <dt>{label}</dt>
            <dd className="dash-figure m-0 font-medium whitespace-nowrap">{value}</dd>
        </div>
    );
}

/** The shared evidence body a selected finding or breakdown row opens into. */
export function Evidence({ actions, chart, detail, figure, merchants, merchantsTitle, stats }: EvidenceProps) {
    return (
        <div className="pt-3">
            <div className="text-muted-foreground text-app-label font-medium">{figure.label}</div>
            <div className={`${FIGURE} text-app-figure text-app-ink mt-1 font-medium`}>{figure.value}</div>
            {figure.note === undefined || figure.note === null ? null : (
                <div className="text-app-caption mt-1.5 flex flex-wrap items-center gap-1.5">{figure.note}</div>
            )}
            {detail === undefined || detail === null ? null : (
                <p className="text-muted-foreground text-app-caption mt-2 leading-4">{detail}</p>
            )}
            {stats.length === 0 ? null : (
                <dl className="m-0 mt-3">
                    {stats.map((stat, index) => (
                        <StatRow key={index} label={stat.label} value={stat.value} />
                    ))}
                </dl>
            )}
            {chart === undefined || chart === null ? null : (
                <section className="mt-5">
                    <h3 className="text-app-title font-semibold">{chart.title}</h3>
                    <div className="mt-2 h-40 w-full">
                        <Suspense fallback={null}>
                            <MonthBars
                                bars={chart.bars}
                                color={chart.color}
                                formatAxis={chart.formatAxis}
                                label={chart.label}
                            />
                        </Suspense>
                    </div>
                </section>
            )}
            {merchants.length === 0 ? null : (
                <section className="mt-5">
                    <h3 className="text-app-title font-semibold">{merchantsTitle}</h3>
                    <ul className="m-0 mt-1 list-none p-0">
                        {merchants.map((merchant) => (
                            <li
                                className="border-app-rule text-app-label flex min-h-9 items-center justify-between gap-3 border-b last:border-b-0"
                                key={merchant.id}
                            >
                                <span className="min-w-0 truncate">{merchant.name}</span>
                                <span className={`${FIGURE} shrink-0 whitespace-nowrap`}>{merchant.amount}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {actions === undefined || actions === null ? null : (
                <div className="mt-5 flex flex-wrap items-center gap-2 pb-4">{actions}</div>
            )}
        </div>
    );
}
