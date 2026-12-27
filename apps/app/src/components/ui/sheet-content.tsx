import { Sheet } from "panelui-web/sheet";
import type { ComponentProps, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useWide } from "@/components/dashboard/insights/use-wide";
import { GlassBackdrop } from "@/components/ui/glass";
import { cn } from "@/lib/utils";

import { OverlayHotkeys } from "./overlay-hotkeys";
import "./close-press";

type ContentProps = ComponentProps<typeof Sheet.Content>;

/** Where focus goes once the sheet is gone, read by the popup when it unmounts. */
interface CloseFocus {
    finalFocus?: () => HTMLElement | null;
}

export interface SheetBarProps {
    end?: ReactNode;
    start?: ReactNode;
    title: ReactNode;
}

/** The phone sheet's text header: close on the left, title centred, action tinted on the right. */
export function SheetBar({ end, start, title }: SheetBarProps) {
    return (
        <div className="border-border h-app-control-lg grid shrink-0 grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center border-b px-4">
            <span className="text-app-body text-muted-foreground justify-self-start">{start}</span>
            <Sheet.Title className="text-app-title mx-2 min-w-0 truncate text-center font-semibold">
                {title}
            </Sheet.Title>
            <span className="text-app-body text-app-tint justify-self-end font-semibold">{end}</span>
        </div>
    );
}

/** Portaled outside the shell, so it carries the shell's tokens itself. */
export function SheetContent({
    bar,
    children,
    className,
    inline,
    showClose,
    showGrabber,
    ...props
}: ContentProps & CloseFocus & { bar?: SheetBarProps }) {
    const wide = useWide();
    const { close } = useIntlayer("dashboard-shell");
    const corner = showClose !== false && (wide || !bar?.start);
    let header = null;
    if (bar) {
        header = wide ? (
            <Sheet.Header
                className={cn("[&_h2]:text-app-body min-h-[62px] justify-center border-b py-3", corner && "pe-14")}
                title={bar.title}
            />
        ) : (
            <div className="pt-4">
                <SheetBar {...bar} />
            </div>
        );
    }
    return (
        <Sheet.Content
            className={cn(
                "app-shell ph-no-capture",
                !inline && "app-sheet",
                !inline && !wide && "app-sheet-phone",
                className
            )}
            inline={inline}
            showClose={false}
            showGrabber={wide ? showGrabber : (showGrabber ?? true)}
            {...props}
        >
            {inline ? null : <GlassBackdrop />}
            {corner ? <Sheet.Close aria-label={close.value} className="absolute end-4 top-4 z-10" /> : null}
            {header}
            {inline ? children : <OverlayHotkeys>{children}</OverlayHotkeys>}
        </Sheet.Content>
    );
}
