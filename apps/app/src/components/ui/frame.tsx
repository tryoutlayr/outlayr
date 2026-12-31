import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const ROW = "flex w-full items-center gap-3 px-4 py-3 text-start";

/** A tray around a panel of rows. `plain` drops the tray, so the panel stands alone as a card. */
function Frame({
    className,
    variant = "default",
    ...props
}: ComponentProps<"div"> & { variant?: "default" | "plain" }) {
    return (
        <div
            data-slot="frame"
            data-variant={variant}
            className={cn(
                "group/frame text-foreground flex flex-col",
                // `overflow-hidden` is what gives the panel the tray's bottom corners.
                variant === "default" && "bg-muted overflow-hidden rounded-3xl border",
                className
            )}
            {...props}
        />
    );
}

function FrameHeader({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="frame-header" className={cn("px-4 pt-2.5 pb-3", className)} {...props} />;
}

function FrameTitle({ children, className, ...props }: ComponentProps<"h2">) {
    return (
        <h2 data-slot="frame-title" className={cn("text-muted-foreground text-sm font-medium", className)} {...props}>
            {children}
        </h2>
    );
}

// The panel takes its corners and its edge from the frame's variant, read off the frame's data attribute.
function FramePanel({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="frame-panel"
            className={cn(
                "bg-card text-card-foreground flex flex-col divide-y overflow-hidden group-data-[variant=default]/frame:rounded-t-2xl group-data-[variant=default]/frame:border-t group-data-[variant=plain]/frame:rounded-3xl group-data-[variant=plain]/frame:border group-data-[variant=plain]/frame:shadow-xs",
                className
            )}
            {...props}
        />
    );
}

function FrameRow({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="frame-row" className={cn(ROW, className)} {...props} />;
}

/** A row that is pressed as a whole. */
function FrameRowButton({ className, ...props }: ComponentProps<"button">) {
    return (
        <button
            data-slot="frame-row"
            className={cn(
                ROW,
                "hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-ring cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset",
                className
            )}
            type="button"
            {...props}
        />
    );
}

export { Frame, FrameHeader, FramePanel, FrameRow, FrameRowButton, FrameTitle };
