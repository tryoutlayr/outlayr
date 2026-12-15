import { useContext } from "react";
import { useIntlayer } from "react-intlayer";

import { DashboardContext } from "@/components/dashboard/shell/dashboard";
import { useSample } from "@/components/dashboard/shell/sampled";
import { SidebarTrigger, useSidebarOptional } from "@/components/ui/sidebar";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

import { COMPACT, PANEL } from "./card-frame";

const CHIPS = ["w-20", "w-24"] as const;
const CHART_BARS = ["w-20", "w-28", "w-16", "w-24"] as const;
const TABLE_ROWS = ["w-14", "w-10", "w-16", "w-20", "w-24", "w-12"] as const;
const BUDGETS = ["w-16", "w-24", "w-20"] as const;
const UPCOMING = ["w-14", "w-12", "w-16", "w-10"] as const;
const PANEL_PAD = "p-5 @max-[40rem]:p-0";
const ROW_5 = "@[640px]:grid-cols-[1.25fr_1.05fr_1fr_0.55fr_0.65fr]";

function Block({ className }: { className: string }) {
    return <i aria-hidden className={`bg-app-fill rounded-app-xs block ${className}`} />;
}

function Row({ widths }: { widths: readonly string[] }) {
    // The compiler skips a function with no JSX of its own; react-compiler.test.ts catches it.
    return (
        <>
            {widths.map((width) => (
                <div className="flex h-10 items-center gap-2.5" key={width}>
                    <Block className="rounded-app-sm size-[23px]" />
                    <Block className={`h-3 ${width}`} />
                    <Block className="ms-auto h-3 w-16" />
                </div>
            ))}
        </>
    );
}

export function HomePending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const copy = useIntlayer("dashboard-home");
    const { nav } = useIntlayer("dashboard");
    // Onboarding can show this in the bare shell, which has no sidebar to open.
    const sidebar = useSidebarOptional();
    const sample = useSample();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const metrics = incomeTracking
        ? [copy.kpi.netWorth, copy.kpi.income, copy.kpi.spent, copy.kpi.kept]
        : [copy.kpi.netWorth, copy.kpi.spent];
    return (
        <DashboardContext value={sample}>
            <main
                aria-busy
                aria-label={loadingLabel.value}
                className="@container flex min-w-0 flex-col gap-4.5 px-4 pt-4 pb-6 lg:px-6 lg:pt-[22px]"
            >
                <div className="app-period-title flex min-h-10 flex-wrap items-center gap-2.5">
                    <div className="me-auto flex items-center gap-1">
                        {sidebar ? (
                            <SidebarTrigger className="size-app-control-lg -ms-2 lg:hidden" label={nav.open.value} />
                        ) : null}
                        <Block className="h-6 w-36" />
                    </div>
                    <div className="order-last flex w-full gap-2 @4xl:order-0 @4xl:w-auto">
                        {CHIPS.map((width) => (
                            <Block className={`rounded-app-sm h-8 ${width}`} key={width} />
                        ))}
                    </div>
                    <Block className="rounded-app-sm h-9 w-9 @[28rem]:w-24" />
                </div>
                <div
                    className={`grid grid-cols-2 gap-2.5 @[640px]:gap-3.5 ${incomeTracking ? "@4xl:grid-cols-4" : ""}`}
                >
                    {metrics.map((label) => (
                        <div
                            className="rounded-app-lg border-app-rule bg-app-group flex min-w-0 flex-col border px-3.5 py-3 shadow-(--shadow-app-panel) @[640px]:min-h-[140px] @[640px]:px-4.5 @[640px]:py-4"
                            key={label.value}
                        >
                            <div className="flex items-center gap-1.5">
                                <Block className="hidden size-[17px] rounded-full @[640px]:block" />
                                <Block className="h-3 w-16" />
                            </div>
                            <Block className="mt-1.5 h-6 w-24 max-w-full @[640px]:h-8" />
                            <Block className="mt-[15px] hidden h-[9px] w-full rounded-full @[640px]:block" />
                            <Block className="mt-auto hidden h-3 w-24 @[640px]:mt-3 @[640px]:block" />
                        </div>
                    ))}
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,63fr)_minmax(0,37fr)]">
                    <section
                        className={`${PANEL} ${COMPACT} flex min-h-[306px] min-w-0 flex-col p-5 @max-[40rem]:min-h-0 @max-[40rem]:p-0`}
                    >
                        <div className="flex h-6 items-center justify-between gap-3">
                            <Block className="h-4 w-36" />
                            <Block className="h-3 w-24" />
                        </div>
                        <Block className="mt-4 h-32 opacity-60 @[640px]:h-[221px]" />
                    </section>
                    <section
                        className={`${PANEL} ${COMPACT} flex min-h-[306px] min-w-0 flex-col p-5 @max-[40rem]:min-h-0 @max-[40rem]:p-0`}
                    >
                        <div className="flex items-baseline justify-between gap-3">
                            <Block className="h-4 w-24" />
                            <Block className="h-3 w-16" />
                        </div>
                        <div className="mt-5 flex flex-1 flex-col justify-between gap-3">
                            {CHART_BARS.map((width) => (
                                <div className="flex flex-col gap-2" key={width}>
                                    <div className="flex justify-between gap-2">
                                        <Block className={`h-3 ${width}`} />
                                        <Block className="h-3 w-16" />
                                    </div>
                                    <Block className="rounded-app-xs h-[9px]" />
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
                <div className="grid min-w-0 grid-cols-1 items-start gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <section className={`${PANEL} ${COMPACT}`}>
                        <div className={`flex h-full min-w-0 flex-col ${PANEL_PAD}`}>
                            <div className="flex items-center justify-between gap-3">
                                <Block className="h-4 w-28" />
                                <Block className="rounded-app-sm h-7 w-32" />
                            </div>
                            <div className="@container mt-3">
                                <div
                                    className={`border-app-rule hidden h-8 items-center gap-3 border-b @[640px]:grid ${ROW_5}`}
                                >
                                    {["w-16", "w-14", "w-12", "w-8", "w-10"].map((width) => (
                                        <Block className={`h-2.5 ${width}`} key={width} />
                                    ))}
                                </div>
                                <div className="divide-app-rule divide-y">
                                    {TABLE_ROWS.map((width) => (
                                        <div
                                            className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3.5 @[640px]:h-9 @[640px]:py-0 ${ROW_5}`}
                                            key={width}
                                        >
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <Block className="rounded-app-sm size-6" />
                                                <Block className={`h-3 ${width}`} />
                                            </div>
                                            <Block className="hidden h-5 w-20 rounded-full @[640px]:block" />
                                            <Block className="hidden h-3 w-10 @[640px]:block" />
                                            <Block className="hidden h-3 w-10 @[640px]:block" />
                                            <Block className="h-3 w-16 justify-self-end" />
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <div className="border-app-rule mt-3 flex items-center gap-2 border-t pt-3">
                                <Block className="h-3 w-14" />
                                <Block className="h-3 w-8" />
                                <Block className="ms-auto h-3 w-16" />
                            </div>
                        </div>
                    </section>
                    <section className={`${PANEL} ${COMPACT} divide-app-rule divide-y @max-[40rem]:space-y-4`}>
                        <div className={`min-w-0 ${PANEL_PAD}`}>
                            <div className="flex items-baseline justify-between gap-3">
                                <Block className="h-4 w-24" />
                                <Block className="h-3 w-4" />
                            </div>
                            <div className="mt-2.25 flex flex-col">
                                <Row widths={UPCOMING} />
                            </div>
                        </div>
                        <div className="min-w-0 p-5 @max-[40rem]:px-0">
                            <div className="flex items-center justify-between gap-3">
                                <Block className="h-4 w-20" />
                                <Block className="rounded-app-sm h-6 w-24" />
                            </div>
                            <div className="mt-3 flex flex-col gap-3">
                                {BUDGETS.map((width) => (
                                    <div className="flex flex-col gap-1.5" key={width}>
                                        <div className="flex justify-between">
                                            <Block className={`h-3 ${width}`} />
                                            <Block className="h-3 w-16" />
                                        </div>
                                        <Block className="h-[3px] w-full rounded-full" />
                                    </div>
                                ))}
                            </div>
                            <div className="border-app-rule mt-3 flex items-center gap-2 border-t pt-3">
                                <Block className="h-3 w-16" />
                                <Block className="h-3 w-12" />
                                <Block className="ms-auto h-3 w-14" />
                            </div>
                        </div>
                    </section>
                </div>
            </main>
        </DashboardContext>
    );
}
