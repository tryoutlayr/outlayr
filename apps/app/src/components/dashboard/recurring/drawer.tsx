import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { RecurringModel, Schedule } from "@/lib/recurring";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { DetailFacts, HistoryRows, NextCharges, ScheduleAmount, useScheduleSubtitle } from "./detail";
import { DockedKeys } from "./dock";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu, useHeldByOthers } from "./menu";

function PanelHeader({
    actions,
    model,
    onClose,
    onStep,
    position,
    schedule,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    schedule: Schedule;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const subtitle = useScheduleSubtitle();
    const { ledger } = useDashboard();
    const overdue = schedule.due.length > 0 && schedule.due.every((charge) => charge.day < ledger.today);
    const icon = "text-muted-foreground size-7 max-sm:size-9";
    return (
        <div className="shrink-0 px-5 pt-4 max-sm:px-4">
            <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-0.5">
                    {onStep ? (
                        <Button
                            aria-label={copy.drawer.previousItem.value}
                            className={icon}
                            onClick={() => onStep(-1)}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowUp01Icon} size={16} />
                        </Button>
                    ) : null}
                    {position ? (
                        <span className="dash-figure text-muted-foreground text-app-label min-w-8 text-center tabular-nums">
                            {position}
                        </span>
                    ) : null}
                    {onStep ? (
                        <Button
                            aria-label={copy.drawer.nextItem.value}
                            className={icon}
                            onClick={() => onStep(1)}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowDown01Icon} size={16} />
                        </Button>
                    ) : null}
                </div>
                <div className="flex items-center gap-0.5">
                    <ScheduleMenu
                        actions={actions}
                        className="text-muted-foreground"
                        schedule={schedule}
                        withEntries={schedule.state !== "paused"}
                    />
                    <Button
                        aria-label={copy.close.value}
                        className={icon}
                        onClick={onClose}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <Glyph icon={Cancel01Icon} size={17} />
                    </Button>
                </div>
            </div>
            <div className="mt-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-app-compact font-semibold wrap-anywhere">{schedule.name}</h2>
                    <p
                        className={cn(
                            "text-app-label mt-0.5 wrap-anywhere",
                            overdue ? "text-app-danger-text" : "text-muted-foreground"
                        )}
                    >
                        {subtitle(schedule, model)}
                    </p>
                </div>
                <ScheduleAmount className="text-app-figure shrink-0 font-semibold" schedule={schedule} />
            </div>
        </div>
    );
}

function PanelActions({ actions, schedule }: { actions: ScheduleActions; schedule: Schedule }) {
    const copy = useIntlayer("dashboard-recurring");
    const { state } = schedule;
    const held = useHeldByOthers()(schedule);
    if (state === "stopped") {
        return (
            <div className="mt-3.5 flex items-center gap-1.5">
                <Button onClick={() => actions.logAgain(schedule)} size="sm" type="button" variant="outline">
                    {copy.actions.logAgain}
                </Button>
                <ScheduleMenu actions={actions} className="text-muted-foreground" schedule={schedule} withEntries />
            </div>
        );
    }
    if (state !== "active" || schedule.due.length === 0) {
        return null;
    }
    return (
        <div className="mt-3.5 flex flex-wrap items-center gap-2.5 [&>button]:h-8">
            <Button onClick={() => actions.edit(schedule)} size="sm" type="button" variant="outline">
                {copy.actions.edit}
            </Button>
            {held ? null : (
                <Button onClick={() => actions.pause(schedule)} size="sm" type="button" variant="ghost">
                    {copy.actions.pause}
                </Button>
            )}
            <Button
                className="text-app-danger-text! h-8"
                onClick={() => actions.stop(schedule)}
                size="sm"
                type="button"
                variant="ghost"
            >
                {copy.actions.stop}
            </Button>
        </div>
    );
}

function PanelFooter({
    actions,
    onSkip,
    schedule,
}: {
    actions: ScheduleActions;
    onSkip: (schedule: Schedule) => void;
    schedule: Schedule;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { state } = schedule;
    const held = useHeldByOthers()(schedule);
    const dueCharge = state === "active" ? (schedule.due.at(-1) ?? null) : null;
    const tall = "max-sm:min-h-11";
    let footer: ReactNode;
    if (state === "active" && dueCharge) {
        footer = (
            <div className="flex items-center gap-2">
                <Button className={cn("flex-1", tall)} onClick={() => onSkip(schedule)} type="button" variant="outline">
                    {schedule.due.length > 1 ? copy.log.skipAll({ count: String(schedule.due.length) }) : copy.log.skip}
                </Button>
                <Button
                    className={cn("flex-[1.5]", tall)}
                    onClick={() => actions.log(schedule, dueCharge)}
                    type="button"
                    variant="default"
                >
                    {copy.actions.logIt}
                </Button>
            </div>
        );
    } else if (state === "active") {
        footer = (
            <div className="flex items-center gap-2">
                <Button
                    className={cn("flex-1", tall)}
                    disabled={held}
                    onClick={() => actions.pause(schedule)}
                    type="button"
                    variant="outline"
                >
                    {copy.actions.pause}
                </Button>
                <Button
                    className={cn("flex-1", tall)}
                    onClick={() => actions.edit(schedule)}
                    type="button"
                    variant="default"
                >
                    {copy.actions.edit}
                </Button>
                <ScheduleMenu actions={actions} className="text-muted-foreground" schedule={schedule} withEntries />
            </div>
        );
    } else if (state === "paused") {
        footer = (
            <div className="flex items-center gap-2">
                <Button
                    className={cn("flex-1", tall)}
                    onClick={() => actions.edit(schedule)}
                    type="button"
                    variant="outline"
                >
                    {copy.actions.edit}
                </Button>
                <Button
                    className={cn("flex-1", tall)}
                    disabled={held}
                    onClick={() => actions.resume(schedule)}
                    type="button"
                    variant="default"
                >
                    {copy.actions.resume}
                </Button>
            </div>
        );
    } else {
        footer = (
            <Button
                className={cn("w-full", tall)}
                onClick={() => actions.restart(schedule)}
                type="button"
                variant="default"
            >
                {copy.actions.restart}
            </Button>
        );
    }
    return (
        <div className="border-app-rule shrink-0 border-t px-5 py-4 max-sm:px-4 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {footer}
            {held && state !== "stopped" ? (
                <p className="text-muted-foreground text-app-label mt-2.5">{copy.actions.othersOnly}</p>
            ) : null}
        </div>
    );
}

export function SchedulePanel({
    actions,
    model,
    onClose,
    onSkip,
    onStep,
    position,
    returnFocus,
    schedule,
    step,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    onClose: () => void;
    onSkip: (schedule: Schedule) => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    returnFocus: (item: string) => HTMLElement | null;
    schedule: Schedule | null;
    step?: "next" | "prev";
}) {
    const copy = useIntlayer("dashboard-recurring");
    const phone = useViewport({ below: 48 });
    const surface = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState(schedule);
    if (schedule && schedule !== shown) {
        setShown(schedule);
    }
    if (!shown) {
        return null;
    }
    const history = model.history.get(shown.id) ?? [];
    const content = (
        <div
            className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col"
            data-recurring-sheet
            ref={surface}
            tabIndex={-1}
        >
            <DockedKeys active={schedule !== null} onClose={onClose} onStep={onStep} surface={surface} />
            <PanelHeader
                actions={actions}
                model={model}
                onClose={onClose}
                onStep={onStep}
                position={position}
                schedule={shown}
            />
            <div
                className={cn(
                    "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-4 max-sm:px-4",
                    step && "app-step-in"
                )}
                data-step={step}
                key={shown.id}
            >
                <DetailFacts schedule={shown} />
                <NextCharges schedule={shown} />
                <section className="mt-5 min-w-0">
                    <div className="flex items-baseline justify-between gap-3">
                        <h3 className="text-app-title font-semibold">{copy.detail.history}</h3>
                        {shown.state !== "paused" && history.length > 0 ? (
                            <Button
                                className="text-muted-foreground hover:text-app-ink text-app-label -me-2 h-7 px-2"
                                onClick={() => actions.entries(shown)}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                {copy.drawer.allEntries}
                            </Button>
                        ) : null}
                    </div>
                    <div className="mt-1">
                        <HistoryRows entries={history} income={shown.seed.income} />
                    </div>
                </section>
                <PanelActions actions={actions} schedule={shown} />
            </div>
            <PanelFooter actions={actions} onSkip={onSkip} schedule={shown} />
        </div>
    );
    if (phone) {
        return (
            <Drawer
                onOpenChange={(open) => (open ? undefined : onClose())}
                open={schedule !== null}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-bg text-app-ink rounded-t-app-2xl data-[swipe-direction=down]:rounded-t-app-2xl max-h-[92dvh] data-[swipe-direction=down]:border-t-0"
                    finalFocus={() => returnFocus(shown.id)}
                >
                    <DrawerTitle className="sr-only">{shown.name}</DrawerTitle>
                    {content}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Sheet onOpenChange={(open) => (open ? undefined : onClose())} open={schedule !== null}>
            <SheetContent
                className="app-shell ph-no-capture border-border bg-app-bg text-app-ink rounded-app-lg inset-y-3 right-3 h-auto w-[min(392px,calc(100vw-2rem))] max-w-none gap-0 border p-0 shadow-(--shadow-app-sheet) duration-(--duration-app-slide)"
                finalFocus={() => returnFocus(shown.id)}
                side="right"
            >
                <SheetTitle className="sr-only">{shown.name}</SheetTitle>
                {content}
            </SheetContent>
        </Sheet>
    );
}
