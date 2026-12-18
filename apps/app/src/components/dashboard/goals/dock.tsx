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

import { useDockOpening, useDockedKeys } from "../recurring/dock";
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
    opening,
    step,
}: {
    children: ReactNode;
    frame: "docked" | "sheet" | "drawer";
    opening: boolean;
    step?: "next" | "prev";
}) {
    let motion = "";
    if (step) {
        motion = "app-step-in";
    } else if (opening) {
        motion = "app-rise-in";
    }
    const bottom = frame === "drawer" ? "pb-[max(1.5rem,env(safe-area-inset-bottom))]" : "pb-6";
    return (
        <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 ${bottom} ${motion}`}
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
    opening,
    step,
    view,
}: {
    detail: GoalDetailData;
    frame: "docked" | "sheet" | "drawer";
    opening: boolean;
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
        <PanelBody frame={frame} opening={opening} step={step}>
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
    docked,
    onClose,
    onStep,
    openerOf,
    position,
    row,
    step,
}: {
    docked: boolean;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    /** The row that opened the panel, or the list itself, for the sheet to hand focus back to. */
    openerOf: (id: string) => HTMLElement | null;
    position: ReactNode;
    row: GoalView | null;
    step?: "next" | "prev";
}) {
    const phone = useViewport({ below: 48 });
    const animate = useDockOpening(row?.id ?? null);
    const surface = useRef<HTMLElement>(null);
    useDockedKeys({ active: docked && row !== null, onClose, onStep, surface });
    // The sheet slides out after the row clears, and it should carry the row with it.
    const [shown, setShown] = useState(row);
    if (row !== null && row !== shown) {
        setShown(row);
    }
    const detail = useGoalDetail(shown);
    if (shown === null || detail === null) {
        return null;
    }
    let frame: "docked" | "drawer" | "sheet" = "sheet";
    if (docked) {
        frame = "docked";
    } else if (phone) {
        frame = "drawer";
    }
    const body = <GoalBody detail={detail} frame={frame} key={shown.id} opening={animate} step={step} view={shown} />;
    if (docked) {
        return (
            <aside
                className={`app-goal-dock bg-app-bg border-border sticky top-0 ms-2 -me-6 -mb-6 flex h-[calc(100dvh-4rem)] w-[438px] shrink-0 flex-col self-start overflow-hidden border-s max-xl:hidden ${animate ? "app-dock-in" : ""}`}
                data-closing={row === null || undefined}
                inert={row === null}
                onAnimationEnd={(event) => {
                    if (event.target === event.currentTarget && row === null) {
                        setShown(null);
                    }
                }}
                ref={surface}
            >
                {/* 437 is the content box: 438 less the left border, fixed so the width tween never reflows it. */}
                <div className="flex h-full w-[437px] shrink-0 flex-col">
                    <DockHeader onClose={onClose} onStep={onStep} position={position} view={shown} />
                    {body}
                </div>
            </aside>
        );
    }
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
                    <DockHeader onClose={onClose} onStep={onStep} position={position} view={shown} />
                    {body}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Sheet onOpenChange={(open) => (open ? undefined : onClose())} open={row !== null}>
            <SheetContent
                className="app-shell ph-no-capture bg-app-bg text-app-ink border-border w-[min(438px,calc(100vw-2rem))] max-w-none gap-0 p-0 shadow-(--shadow-app-sheet)"
                finalFocus={() => openerOf(shown.id)}
                side="right"
            >
                <SheetTitle className="sr-only">{shown.name}</SheetTitle>
                <DockHeader onClose={onClose} onStep={onStep} position={position} view={shown} />
                {body}
            </SheetContent>
        </Sheet>
    );
}
