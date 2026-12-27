import { useOnMount } from "@outlayr/shared/lifecycle";
import { Suspense, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useWide } from "@/components/dashboard/insights/use-wide";
import { DashboardContext } from "@/components/dashboard/shell/dashboard";
import type { Dashboard } from "@/components/dashboard/shell/dashboard";
import { LazyPeriodPicker, warmPeriodPicker } from "@/components/dashboard/shell/lazy-period-picker";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import type { PopoverAnchor } from "@/components/ui/popover";

interface PeriodPopupProps {
    align?: "start" | "end";
    anchor?: PopoverAnchor;
    children: ReactNode;
    ranges?: boolean;
    render: ReactElement;
    scoped?: Dashboard;
}

/** The trigger shell every period picker shares: Popover on desktop, bottom Drawer below lg. */
export function PeriodPopup({ align = "end", anchor, children, ranges = false, render, scoped }: PeriodPopupProps) {
    const wide = useWide();
    const { filters: copy } = useIntlayer("dashboard");
    const [open, setOpen] = useState(false);
    // Menus open instantly, and a tap has no hover to warm the chunk on, so it starts with the trigger.
    useOnMount(() => {
        warmPeriodPicker();
    });
    const done = () => setOpen(false);
    const picker = scoped ? (
        <DashboardContext value={scoped}>
            <LazyPeriodPicker calendarYear onDone={done} ranges={ranges} />
        </DashboardContext>
    ) : (
        <LazyPeriodPicker onDone={done} ranges={ranges} />
    );
    if (!wide) {
        return (
            <Drawer onOpenChange={(next) => setOpen(next)} open={open} showSwipeHandle swipeDirection="down">
                <DrawerTrigger onFocus={warmPeriodPicker} onPointerEnter={warmPeriodPicker} render={render}>
                    {children}
                </DrawerTrigger>
                <Suspense fallback={null}>
                    <DrawerContent className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl">
                        <DrawerTitle className="sr-only">{copy.period.value}</DrawerTitle>
                        <OverlayHotkeys>{picker}</OverlayHotkeys>
                    </DrawerContent>
                </Suspense>
            </Drawer>
        );
    }
    return (
        <Popover onOpenChange={(next) => setOpen(next)} open={open}>
            <PopoverTrigger onFocus={warmPeriodPicker} onPointerEnter={warmPeriodPicker} render={render}>
                {children}
            </PopoverTrigger>
            <Suspense fallback={null}>
                <PopoverContent
                    instant
                    align={align}
                    anchor={anchor}
                    className="w-max max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
                    sideOffset={8}
                >
                    <PopoverTitle className="sr-only">{copy.period.value}</PopoverTitle>
                    {picker}
                </PopoverContent>
            </Suspense>
        </Popover>
    );
}
