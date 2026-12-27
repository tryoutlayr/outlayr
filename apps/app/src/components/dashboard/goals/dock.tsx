import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { viewTransition } from "@/lib/motion";
import { useViewport } from "@/lib/viewport";

import { DockedKeys } from "../recurring/dock";
import { BalanceChart } from "./chart";
import { ContributionHistory } from "./contributions";
import { DeadlineRow, FinishScenarios, FinishStrip } from "./finish-strip";
import type { GoalView } from "./model";
import { useGoalMoney } from "./parts";
import {
    GoalMeter,
    GoalStandingText,
    GoalSummary,
    PairRow,
    SectionHead,
    missingRateMessage,
    useGoalDetail,
} from "./shared";
import type { GoalDetailData } from "./shared";

function PanelBody({
    children,
    frame,
    step,
}: {
    children: ReactNode;
    frame: "sheet" | "drawer";
    step?: "next" | "prev";
}) {
    const bottom = frame === "drawer" ? "pb-[max(1.5rem,env(safe-area-inset-bottom))]" : "pb-6";
    return (
        <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 ${bottom} ${step ? "app-step-in" : ""}`}
            data-step={step}
        >
            {children}
        </div>
    );
}

function DockHeader({
    onClose,
    onStep,
    position,
    view,
}: {
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const showStep = onStep !== null && position !== null && position !== undefined;
    return (
        <div className="shrink-0 px-5">
            <div className="flex h-[52px] items-center justify-between gap-2 border-b">
                <Button
                    className="text-app-label h-8 px-0 font-medium hover:bg-transparent! max-sm:h-11"
                    nativeButton={false}
                    render={
                        <Link
                            params={{ goalId: view.id }}
                            to="/goals/$goalId"
                            viewTransition={viewTransition("push-left")}
                        />
                    }
                    variant="ghost"
                >
                    {copy.panel.fullPage}
                </Button>
                <Button
                    aria-label={copy.detail.closePanel.value}
                    className="text-muted-foreground -me-1.5 size-7 max-sm:size-11"
                    onClick={onClose}
                    size="icon-sm"
                    variant="ghost"
                >
                    <Glyph icon={Cancel01Icon} size={17} />
                </Button>
            </div>
            <div className="flex h-[52px] items-center justify-between gap-2">
                <h3 className="text-app-title min-w-0 truncate font-semibold">{view.name}</h3>
                {showStep ? (
                    <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                            aria-label={copy.detail.previousGoal.value}
                            className="text-muted-foreground size-7 max-sm:size-11"
                            onClick={() => onStep(-1)}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowUp01Icon} size={16} />
                        </Button>
                        <span className="dash-figure text-muted-foreground text-app-label min-w-10 text-center">
                            {position}
                        </span>
                        <Button
                            aria-label={copy.detail.nextGoal.value}
                            className="text-muted-foreground size-7 max-sm:size-11"
                            onClick={() => onStep(1)}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowDown01Icon} size={16} />
                        </Button>
                    </div>
                ) : null}
            </div>
        </div>
    );
}

function GoalBody({
    detail,
    frame,
    step,
    view,
}: {
    detail: GoalDetailData;
    frame: "sheet" | "drawer";
    step?: "next" | "prev";
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const { chart, hasCompleted, plan, projection, rows } = detail;
    const { reached } = view.progress;
    const { comparable } = view;
    const undated = view.targetDay === null;
    const pastDue = view.targetDay !== null && view.targetDay < ledger.today && !reached;
    const hasForecast = comparable && !reached && !pastDue && !undated && chart !== null && projection !== null;
    const hasChart = chart !== null && (hasForecast || chart.todayIndex > 0);
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const remaining = view.savedCurrency === view.targetCurrency ? view.progress.remaining : null;
    return (
        <PanelBody frame={frame} step={step}>
            <GoalSummary view={view}>
                {undated && !reached ? (
                    <>
                        {remaining === null ? null : (
                            <PairRow className="mt-3" label={copy.kpi.toGo}>
                                {format(remaining, view.savedCurrency)}
                            </PairRow>
                        )}
                        <DeadlineRow view={view} />
                    </>
                ) : null}
            </GoalSummary>
            {comparable ? null : (
                <section className="mt-5 min-w-0">
                    <SectionHead title={copy.chart.title} />
                    <p className="text-muted-foreground text-app-label mt-2 border-b pb-4">
                        {missingRateMessage(view, copy)}
                    </p>
                </section>
            )}
            {hasChart ? (
                <div className="mt-5 min-w-0">
                    <BalanceChart chart={chart} mode="compact" view={view} />
                </div>
            ) : null}
            {hasForecast && projection !== null && view.targetDay !== null ? (
                <>
                    <FinishStrip mode="compact" projection={projection.day} targetDay={view.targetDay} view={view} />
                    {plan === null ? null : (
                        <div className="mt-5 min-w-0">
                            <FinishScenarios
                                hasCompleted={hasCompleted}
                                mode="compact"
                                plan={plan}
                                targetDay={view.targetDay}
                            />
                        </div>
                    )}
                </>
            ) : null}
            {comparable && !hasForecast && !reached && !undated ? (
                <section className="mt-5 min-w-0">
                    {hasChart ? null : (
                        <>
                            <SectionHead
                                right={pastDue ? <GoalStandingText view={view} /> : undefined}
                                title={copy.chart.title}
                            />
                            <GoalMeter className="mt-1" even={even} mode="pace" value={view.progress.fraction} />
                        </>
                    )}
                    <DeadlineRow view={view} />
                    {pastDue && remaining !== null ? (
                        <PairRow label={copy.columns.saved}>{format(view.saved, view.savedCurrency)}</PairRow>
                    ) : null}
                    {pastDue ? (
                        <PairRow label={copy.columns.target}>{format(view.target, view.targetCurrency)}</PairRow>
                    ) : null}
                </section>
            ) : null}
            <ContributionHistory className="mt-5" mode="compact" rows={rows} view={view} />
        </PanelBody>
    );
}

export function GoalPanel({
    onClose,
    onStep,
    openerOf,
    position,
    row,
    step,
}: {
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    /** The row that opened the panel, or the list itself, to hand focus back to. */
    openerOf: (id: string) => HTMLElement | null;
    position: ReactNode;
    row: GoalView | null;
    step?: "next" | "prev";
}) {
    const phone = useViewport({ below: 48 });
    const surface = useRef<HTMLDivElement>(null);
    // The sheet slides out after the row clears, and it should carry the row and its place in the list with it.
    const [held, setHeld] = useState({ onStep, position, row });
    if (row !== null && row !== held.row) {
        setHeld({ onStep, position, row });
    }
    const { row: shown } = held;
    const header = row === null ? held : { onStep, position };
    const detail = useGoalDetail(shown);
    if (shown === null || detail === null) {
        return null;
    }
    const panel = (
        <div className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col" ref={surface} tabIndex={-1}>
            <DockedKeys active={row !== null} onClose={onClose} onStep={onStep} surface={surface} />
            <DockHeader onClose={onClose} onStep={header.onStep} position={header.position} view={shown} />
            <GoalBody detail={detail} frame={phone ? "drawer" : "sheet"} key={shown.id} step={step} view={shown} />
        </div>
    );
    if (phone) {
        return (
            <Drawer
                onOpenChange={(open) => (open ? undefined : onClose())}
                open={row !== null}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-bg text-app-ink rounded-t-app-2xl data-[swipe-direction=down]:rounded-t-app-2xl max-h-[92dvh] data-[swipe-direction=down]:border-t-0"
                    finalFocus={() => openerOf(shown.id)}
                >
                    <DrawerTitle className="sr-only">{shown.name}</DrawerTitle>
                    {panel}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Sheet onOpenChange={(open) => (open ? undefined : onClose())} open={row !== null}>
            <SheetContent
                className="app-shell ph-no-capture border-border bg-app-bg text-app-ink rounded-app-lg inset-y-3 right-3 h-auto w-[min(438px,calc(100vw-2rem))] max-w-none gap-0 border p-0 shadow-(--shadow-app-sheet) duration-(--duration-app-slide)"
                finalFocus={() => openerOf(shown.id)}
                initialFocus={surface}
                side="right"
            >
                <SheetTitle className="sr-only">{shown.name}</SheetTitle>
                {panel}
            </SheetContent>
        </Sheet>
    );
}
